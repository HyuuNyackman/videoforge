import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "../core/config.js";
import { DICT_USAGE, runDictCommand } from "./dict.js";
import { VOICES_USAGE, runVoicesCommand } from "./voices.js";
import { runStages, type StageDefinition } from "../core/runner.js";
import { PublishError, createUploadStage, formatPublishError } from "../publish/index.js";
import { llmClientsFromEnv } from "../llm/index.js";
import { createScriptStage } from "../script/index.js";
import { createLlmTopicChooser, createSelectStages } from "../select/index.js";
import { createRemotionRender, renderCommand, type RenderFn } from "../render/index.js";
import { createRenderStage } from "./render-stage.js";
import { createSynthStage } from "../timeline/index.js";
import { PIPELINE_STAGES } from "../core/stages.js";
import { GENERATE_STAGES, PUBLISH_STAGES, isStageName, type StageName } from "../core/types.js";

export interface CliEnv {
  stages?: readonly StageDefinition[];
  render?: RenderFn;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  log?: (message: string) => void;
  /** エンジンの HTTP を差し替える (テスト用) */
  fetch?: typeof fetch;
}

const USAGE = `使い方:
  vf generate [--from <段階>] [--to <段階>] [--run-id <id>] [--dry-run] [--config <パス>]
  vf publish  --run-id <id> [--from <段階>] [--to <段階>] [--dry-run] [--config <パス>]
  vf render   --input <render-input のディレクトリ> --out <出力のディレクトリ>
              (出力: landscape.mp4、shorts.mp4 (入力にあれば)、thumbnail.png)
  vf voices   list | audition | say   (声の試聴。下に詳細)

段階: collect, select, script, synth, render, upload, record
  generate は collect〜render、publish は upload〜record
  --from を指定すると、その段階から --to までを作り直す
  --dry-run は外へ出る処理 (投稿・state への書き込み) をしない (環境変数 DRY_RUN=true でも)

${DICT_USAGE}

${VOICES_USAGE}`;

const DEFAULT_CONFIG = "config/videoforge.json";

/** 日本時間の日付 `YYYYMMDD`。 */
function jstDate(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10).replaceAll("-", "");
}

function stageArg(label: string, value: string | undefined, allowed: readonly StageName[]) {
  if (value === undefined) return undefined;
  if (!isStageName(value) || !allowed.includes(value)) {
    throw new Error(`${label} に指定できない段階です: ${value} (${allowed.join(", ")})`);
  }
  return value;
}

/** CLI の本体。終了コードを返す。 */
export async function main(argv: readonly string[], cli: CliEnv = {}): Promise<number> {
  const log = cli.log ?? ((message: string) => console.log(message));
  const env = cli.env ?? process.env;
  const now = cli.now ?? (() => new Date());
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        from: { type: "string" },
        to: { type: "string" },
        "run-id": { type: "string" },
        "dry-run": { type: "boolean", default: false },
        config: { type: "string", default: DEFAULT_CONFIG },
        dict: { type: "string" },
        input: { type: "string" },
        out: { type: "string" },
        engine: { type: "string" },
        engines: { type: "string" },
        voices: { type: "string" },
        voice: { type: "string" },
        text: { type: "string" },
        script: { type: "string" },
        speed: { type: "string" },
        repeat: { type: "string" },
        dictionary: { type: "string" },
        "voicevox-url": { type: "string" },
        "aivisspeech-url": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    const [command, ...rest] = positionals;
    if (values.help || command === undefined) {
      log(USAGE);
      return values.help ? 0 : 2;
    }
    if (command === "dict") {
      return await runDictCommand(rest, {
        runId: values["run-id"],
        dictPath: values.dict,
        configPath: values.config,
        log,
      });
    }
    if (command === "voices") {
      return await runVoicesCommand(rest, {
        engine: values.engine,
        engines: values.engines,
        voices: values.voices,
        voice: values.voice,
        text: values.text,
        script: values.script,
        dict: values.dict,
        dictionary: values.dictionary,
        speed: values.speed,
        repeat: values.repeat,
        out: values.out,
        voicevoxUrl: values["voicevox-url"],
        aivisspeechUrl: values["aivisspeech-url"],
        fetch: cli.fetch,
        now,
        log,
      });
    }
    if (command === "render" && rest.length === 0) {
      // 描画は入力と出力のパスだけで動く。設定や runId は読まない
      if (values.input === undefined || values.out === undefined) {
        log(`render には --input と --out が要ります\n\n${USAGE}`);
        return 2;
      }
      await renderCommand(
        { inputDir: values.input, outDir: values.out, log },
        cli.render ?? createRemotionRender(),
      );
      return 0;
    }
    if (rest.length > 0 || (command !== "generate" && command !== "publish")) {
      log(`不明なコマンドです: ${positionals.join(" ")}\n\n${USAGE}`);
      return 2;
    }

    const allowed = command === "generate" ? GENERATE_STAGES : PUBLISH_STAGES;
    const from = stageArg("--from", values.from, allowed);
    const to = stageArg("--to", values.to, allowed);

    let runId = values["run-id"];
    if (runId === undefined) {
      if (command === "publish") throw new Error("publish には --run-id が要ります");
      runId = `${jstDate(now())}-${Math.random().toString(16).slice(2, 6)}`;
    }
    // runId はディレクトリ名に使うので、パスの区切りを含められない
    if (!/^[A-Za-z0-9_-]+$/.test(runId)) {
      throw new Error(`--run-id は英数字・_・- だけにしてください: ${runId}`);
    }

    const config = await loadConfig(values.config);
    const dryRun = values["dry-run"] || env.DRY_RUN === "true";
    // upload・script は実装した段階に差し替える (テストでは `cli.stages` で全体を差し替えられる)
    const uploadStage = createUploadStage({ env, now });
    // 選定と台本は、Gemini → Groq の順で LLM を使う。dry-run とキーなしでは使わない
    const llmClients = dryRun ? [] : llmClientsFromEnv(env);
    const chooser = llmClients.length > 0 ? createLlmTopicChooser(llmClients) : undefined;
    const selectStages = createSelectStages({ env, configPath: values.config, now, chooser });
    const replaced: Partial<Record<StageName, StageDefinition>> = {
      collect: selectStages.collect,
      select: selectStages.select,
      script: createScriptStage({ env }),
      synth: createSynthStage({ ...(cli.fetch ? { fetch: cli.fetch } : {}) }),
      render: createRenderStage(cli.render),
      upload: uploadStage,
    };
    const defaultStages = PIPELINE_STAGES.map((stage) => replaced[stage.name] ?? stage);
    const stages = (cli.stages ?? defaultStages).filter((stage) => allowed.includes(stage.name));
    log(`runId: ${runId}`);
    const results = await runStages({
      stages,
      from,
      to,
      now,
      ctx: { runId, runDir: join(config.runsDir, runId), config, dryRun, log },
    });
    log(results.map((r) => `${r.stage}=${r.status}`).join(" ") || "動かす段階がありません");
    return 0;
  } catch (error) {
    if (error instanceof PublishError) {
      log(`エラー: ${formatPublishError(error)}`);
      return 1;
    }
    log(`エラー: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
