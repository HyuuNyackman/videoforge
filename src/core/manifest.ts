import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { STAGE_NAMES } from "./types.js";

/** 1 つの段階の記録。 */
export const StageRecord = z.object({
  /** この段階が読んだ入力のハッシュ。変われば作り直す */
  inputHash: z.string().min(1),
  /** 実行のディレクトリからの相対パス */
  outputs: z.array(z.string()),
  finishedAt: z.iso.datetime({ offset: true }),
  /** dry-run で動かした記録。本番の実行では「終わった」と数えない */
  dryRun: z.boolean(),
  /** LLM を使った段階の記録。書いたモデルと、呼んだ回数、Claude のトークン数 */
  llm: z
    .object({
      /** 最後に成功したモデル。1 回も成功しなかったときは省く */
      model: z.string().min(1).optional(),
      /** この段階で成功したモデル (呼び出しの順)。台本の段階は、モデルが途中で替わることがある */
      models: z.array(z.string().min(1)).min(1).optional(),
      /** Claude が返した入力・出力のトークン数。Claude を呼ばなかった段階は省く */
      tokens: z
        .object({
          input: z.number().int().nonnegative(),
          output: z.number().int().nonnegative(),
        })
        .optional(),
      /** 成功した形。`schema` は簡単にしたスキーマ、`json` は JSON モード */
      schemaForm: z.enum(["schema", "json"]).optional(),
      /** スキーマが API に断られて JSON モードに落とした回数。なければ省く */
      jsonModeFallbacks: z.number().int().positive().optional(),
      /** 1 日の無料枠を使い切り、この段階で飛ばした (または使い切りを見つけた) モデル。なければ省く */
      quotaExhausted: z.array(z.string().min(1)).min(1).optional(),
      calls: z.number().int().nonnegative(),
    })
    .optional(),
});
export type StageRecord = z.infer<typeof StageRecord>;

/** 実行ごとの `manifest.json`。 */
export const Manifest = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1),
  createdAt: z.iso.datetime({ offset: true }),
  stages: z.partialRecord(z.enum(STAGE_NAMES), StageRecord),
});
export type Manifest = z.infer<typeof Manifest>;

export const MANIFEST_FILE = "manifest.json";

export function newManifest(runId: string, now: Date): Manifest {
  return { schemaVersion: 1, runId, createdAt: now.toISOString(), stages: {} };
}

/** manifest を読む。なければ `null`。壊れていればエラー (黙って作り直さない)。 */
export async function readManifest(runDir: string): Promise<Manifest | null> {
  let text: string;
  try {
    text = await readFile(join(runDir, MANIFEST_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return Manifest.parse(JSON.parse(text));
}

/** 途中で落ちても半端なファイルが残らないよう、書いてから置き換える。 */
export async function writeManifest(runDir: string, manifest: Manifest): Promise<void> {
  const path = join(runDir, MANIFEST_FILE);
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify(manifest, null, 2)}\n`);
  await rename(temp, path);
}
