import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "./config.js";
import { newManifest, readManifest, writeManifest } from "./manifest.js";
import { STAGE_NAMES, type StageName } from "./types.js";

/** 段階の中身に渡す、実行の情報。 */
export interface StageContext {
  runId: string;
  /** `<runsDir>/<runId>` */
  runDir: string;
  config: Config;
  /** true のとき、外へ出る処理 (投稿・state への書き込みなど) をしない */
  dryRun: boolean;
  log: (message: string) => void;
}

/**
 * 段階の定義。「入力のファイルを読み、出力のファイルを書く」処理にする。
 * `inputs` と `outputs` は、実行のディレクトリからの相対パス (ディレクトリも可)。
 */
/** 段階が `manifest.json` に残したい情報 */
export interface StageOutcome {
  llm?: {
    model?: string;
    models?: string[];
    tokens?: { input: number; output: number };
    schemaForm?: "schema" | "json";
    jsonModeFallbacks?: number;
    quotaExhausted?: string[];
    calls: number;
  };
}

export interface StageDefinition {
  name: StageName;
  inputs: readonly string[];
  outputs: readonly string[];
  /** 入力のファイルのほかに、結果を変える値 (設定など)。ハッシュに混ぜる */
  hashExtra?: (ctx: StageContext) => string;
  run: (ctx: StageContext) => Promise<StageOutcome | void>;
}

export type StageStatus = "ran" | "cached";

export interface StageResult {
  stage: StageName;
  status: StageStatus;
}

export interface RunOptions {
  stages: readonly StageDefinition[];
  ctx: StageContext;
  /** この段階から動かす。指定したら、これ以降は記録に関わらず作り直す */
  from?: StageName | undefined;
  /** この段階まで動かす */
  to?: StageName | undefined;
  now?: () => Date;
}

export class RunnerError extends Error {
  override name = "RunnerError";
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** ファイルまたはディレクトリ (中身を名前順に) をハッシュに混ぜる。 */
async function updateWithPath(hash: ReturnType<typeof createHash>, root: string, rel: string) {
  const full = join(root, rel);
  let info;
  try {
    info = await stat(full);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new RunnerError(`入力がありません: ${rel}`);
    }
    throw error;
  }
  if (info.isDirectory()) {
    hash.update(`dir:${rel}\0`);
    const names = (await readdir(full)).sort();
    for (const name of names) await updateWithPath(hash, root, join(rel, name));
  } else {
    hash.update(`file:${rel}\0`);
    hash.update(await readFile(full));
    hash.update("\0");
  }
}

/** 段階の入力のハッシュ。入力のファイルの中身と、`hashExtra` で決まる。 */
export async function computeInputHash(stage: StageDefinition, ctx: StageContext): Promise<string> {
  const hash = createHash("sha256");
  hash.update(`stage:${stage.name}\0`);
  hash.update(`extra:${stage.hashExtra?.(ctx) ?? ""}\0`);
  for (const input of stage.inputs) await updateWithPath(hash, ctx.runDir, input);
  return hash.digest("hex");
}

/**
 * 段階を順に動かす。
 * - `from` を指定しないとき: 記録の入力のハッシュが同じで、出力があり、dry-run の記録でない段階は飛ばす。
 * - `from` を指定したとき: `from` から `to` までを作り直す。前の段階は動かさない。
 * - dry-run の記録は残すが、本番の実行では「終わった」と数えない。
 */
export async function runStages(options: RunOptions): Promise<StageResult[]> {
  const { stages, ctx, from, to } = options;
  const now = options.now ?? (() => new Date());

  const names = stages.map((stage) => stage.name);
  for (const [label, value] of [
    ["--from", from],
    ["--to", to],
  ] as const) {
    if (value !== undefined && !names.includes(value)) {
      throw new RunnerError(`${label} に指定できない段階です: ${value} (${names.join(", ")})`);
    }
  }
  const fromIndex = from === undefined ? 0 : STAGE_NAMES.indexOf(from);
  const toIndex = to === undefined ? STAGE_NAMES.length - 1 : STAGE_NAMES.indexOf(to);
  if (fromIndex > toIndex) {
    throw new RunnerError(`--from (${from}) が --to (${to}) より後ろです`);
  }

  const manifest = (await readManifest(ctx.runDir)) ?? newManifest(ctx.runId, now());
  if (manifest.runId !== ctx.runId) {
    throw new RunnerError(`manifest の runId (${manifest.runId}) が実行の ${ctx.runId} と違います`);
  }

  const results: StageResult[] = [];
  for (const stage of stages) {
    const index = STAGE_NAMES.indexOf(stage.name);
    if (index < fromIndex || index > toIndex) continue;

    const inputHash = await computeInputHash(stage, ctx);
    const record = manifest.stages[stage.name];
    if (from === undefined && record && !record.dryRun && record.inputHash === inputHash) {
      const present = await Promise.all(
        record.outputs.map((output) => exists(join(ctx.runDir, output))),
      );
      if (present.every(Boolean)) {
        ctx.log(`${stage.name}: 入力が同じなので飛ばします`);
        results.push({ stage: stage.name, status: "cached" });
        continue;
      }
    }

    ctx.log(`${stage.name}: 実行します${ctx.dryRun ? " (dry-run)" : ""}`);
    const outcome = await stage.run(ctx);
    const missing: string[] = [];
    for (const output of stage.outputs) {
      if (!(await exists(join(ctx.runDir, output)))) missing.push(output);
    }
    if (missing.length > 0) {
      throw new RunnerError(`${stage.name}: 出力ができていません: ${missing.join(", ")}`);
    }
    manifest.stages[stage.name] = {
      inputHash,
      outputs: [...stage.outputs],
      finishedAt: now().toISOString(),
      dryRun: ctx.dryRun,
      ...(outcome?.llm ? { llm: outcome.llm } : {}),
    };
    // 段階ごとに書く。後ろの段階で落ちても、ここまでは再利用できる
    await writeManifest(ctx.runDir, manifest);
    results.push({ stage: stage.name, status: "ran" });
  }
  return results;
}
