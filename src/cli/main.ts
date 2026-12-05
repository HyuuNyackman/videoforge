import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { applyFormatsOverride, loadConfig } from "../core/config.js";
import { buildRunId, jstDate } from "../core/run-id.js";
import { Topic } from "../core/types.js";
import { INBOX_USAGE, llmProviderFromArgs, localInboxFromArgs, runInboxCommand } from "./inbox.js";
import { loadMemoBody, type InboxStore } from "../inbox/index.js";
import { DICT_USAGE, runDictCommand } from "./dict.js";
import {
  OPS_USAGE,
  runHandoffCommand,
  runArchiveCommand,
  runNotifyCommand,
  runSummaryCommand,
  writeStepOutputs,
} from "./ops.js";
import { adoptRunDir } from "./run-dir.js";
import { VOICES_USAGE, runVoicesCommand } from "./voices.js";
import { runStages, type StageDefinition } from "../core/runner.js";
import {
  PublishError,
  createPlanStage,
  createRecordStage,
  createUploadStage,
  formatPublishError,
  historyLoader,
  writePublicUploadRecord,
} from "../publish/index.js";
import {
  LlmUsage,
  clientsForStage,
  llmStageClientsFromEnv,
  type RunProcess,
} from "../llm/index.js";
import { createScriptStage } from "../script/index.js";
import { createLlmTopicChooser, createSelectStages, stateStoreFromEnv } from "../select/index.js";
import type { StateStore } from "../state/index.js";
import type { ArchiveStore } from "../ops/archive.js";
import type { GitHubApi } from "../ops/github.js";
import { createRemotionRender, renderCommand, type RenderFn } from "../render/index.js";
import { createRenderStage } from "./render-stage.js";
import { createSynthStage } from "../timeline/index.js";
import { PIPELINE_STAGES } from "../core/stages.js";
import {
  GENERATE_STAGES,
  PUBLISH_STAGES,
  STAGE_NAMES,
  isStageName,
  type StageName,
} from "../core/types.js";

export interface CliEnv {
  stages?: readonly StageDefinition[];
  render?: RenderFn;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  log?: (message: string) => void;
  /** エンジンの HTTP を差し替える (テスト用) */
  fetch?: typeof fetch;
  /** state の置き場所を差し替える (テスト用)。なければ環境変数から作る */
  store?: Pick<StateStore, "read" | "update">;
  /** GitHub の API を差し替える (テスト用) */
  github?: GitHubApi;
  /** archive の置き場所を差し替える (テスト用) */
  archive?: Pick<ArchiveStore, "push">;
  /** 手元のメモの待ち行列を差し替える (テスト用)。なければ環境変数から作る */
  inbox?: Pick<InboxStore, "read" | "update">;
  /** `claude` の子プロセスの実行を差し替える (テスト用) */
  claudeCodeRun?: RunProcess;
}

const USAGE = `使い方:
  vf generate [--from <段階>] [--to <段階>] [--run-id <id>] [--dry-run] [--config <パス>]
              [--inbox-vault <vault のパス> [--inbox <Inbox のディレクトリ名>] [--inbox-note <ファイル名>]
               [--inbox-body]] [--llm claude-code]
  vf publish  --run-id <id> [--from <段階>] [--to <段階>] [--dry-run] [--config <パス>]
  vf generate は --run-id を省くと、選んだ題材から実行の ID を決める (日付 (日本時間) + 題材のキー)
  vf render   --input <render-input のディレクトリ> --out <出力のディレクトリ>
              (出力: landscape.mp4、shorts.mp4 (入力にあれば)、thumbnail.png)
  vf voices   list | audition | say   (声の試聴。下に詳細)

段階: collect, select, script, synth, render, plan, upload, record
  generate は collect〜plan (plan は publish.json を書く)、publish は upload〜record
  環境変数 VF_FORMATS (例: landscape,shorts) で、作る・上げる形式を上書きする
  --from を指定すると、その段階から --to までを作り直す
  --dry-run は外へ出る処理 (投稿・state への書き込み) をしない (環境変数 DRY_RUN=true でも)
  --inbox-vault は手元の実行だけ (GitHub Actions では拒否)。vault の Inbox を直接読み、待ち行列を通さずに選ぶ段へ渡す
  --inbox-note は --inbox-vault と一緒に使い、そのメモの題材で台本を作る (選ぶ段は飛ばす)
  --llm claude-code (環境変数 VF_LLM でも) は、手元の claude -p だけを LLM にする (手元の実行だけ。Gemini と Claude の API は呼ばない)
  --inbox-body は --inbox-vault と --llm claude-code と一緒に使い、選んだ題材のメモの本文を台本の材料に加える
    (本文は claude -p にだけ渡し、ログ・成果物には残さない)

${OPS_USAGE}

${INBOX_USAGE}

${DICT_USAGE}

${VOICES_USAGE}`;

const DEFAULT_CONFIG = "config/videoforge.json";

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
        workflow: { type: "string" },
        kind: { type: "string" },
        "run-url": { type: "string" },
        manifest: { type: "boolean", default: false },
        stage: { type: "string" },
        "error-kind": { type: "string" },
        vault: { type: "string" },
        inbox: { type: "string" },
        "inbox-vault": { type: "string" },
        "inbox-note": { type: "string" },
        "inbox-body": { type: "boolean", default: false },
        llm: { type: "string" },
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
    if (command === "inbox" && rest.length === 1) {
      return await runInboxCommand(
        {
          action: rest[0],
          vault: values.vault,
          inbox: values.inbox,
          dryRun: values["dry-run"] || env.DRY_RUN === "true",
        },
        { env, now, log, store: cli.inbox },
      );
    }
    if (command === "archive" && rest.length === 1) {
      return await runArchiveCommand(
        {
          action: rest[0],
          runId: values["run-id"],
          out: values.out,
          input: values.input,
          manifest: values.manifest,
          dryRun: values["dry-run"] || env.DRY_RUN === "true",
          configPath: values.config,
        },
        { env, now, log, fetch: cli.fetch, archive: cli.archive },
      );
    }
    if (
      rest.length === 0 &&
      (command === "handoff" || command === "notify" || command === "summary")
    ) {
      const ops = { env, now, log, api: cli.github, fetch: cli.fetch };
      if (command === "handoff") {
        return await runHandoffCommand({ workflow: values.workflow, runId: values["run-id"] }, ops);
      }
      if (command === "notify") {
        return await runNotifyCommand(
          {
            kind: values.kind,
            workflow: values.workflow,
            runId: values["run-id"],
            stage: values.stage,
            errorKind: values["error-kind"],
            runUrl: values["run-url"],
          },
          ops,
        );
      }
      return await runSummaryCommand({ runId: values["run-id"], configPath: values.config }, ops);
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

    // --run-id を省いた generate は、題材が決まってから実行の ID を決める (日付 + 題材のキー)
    const givenRunId = values["run-id"];
    if (givenRunId === undefined && command === "publish") {
      throw new Error("publish には --run-id が要ります");
    }
    if (givenRunId === undefined && from !== undefined && from !== "collect" && from !== "select") {
      throw new Error(`--from ${from} には --run-id が要ります (作り直す実行を指定してください)`);
    }
    // runId はディレクトリ名に使うので、パスの区切りを含められない
    if (givenRunId !== undefined && !/^[A-Za-z0-9_-]+$/.test(givenRunId)) {
      throw new Error(`--run-id は英数字・_・- だけにしてください: ${givenRunId}`);
    }
    const provisionalId = jstDate(now());

    const config = applyFormatsOverride(await loadConfig(values.config), env.VF_FORMATS);
    const dryRun = values["dry-run"] || env.DRY_RUN === "true";
    const localInbox = await localInboxFromArgs(
      {
        command,
        vault: values["inbox-vault"],
        inbox: values.inbox,
        note: values["inbox-note"],
      },
      env,
    );
    const llmProvider = llmProviderFromArgs(
      { llm: values.llm, inboxBody: values["inbox-body"], hasInboxVault: localInbox !== undefined },
      env,
    );
    const store = cli.store ?? stateStoreFromEnv(env);
    const loadHistory = historyLoader(store);
    // 選定と台本は、設定の順にモデルを 1 回ずつ試す (Gemini の無料枠を先に、最後に Claude)。失敗したら次のモデルへ回る。
    // 呼ぶ回数の上限は、選定と台本で共有する。dry-run では使わない
    const llmUsage = new LlmUsage(
      config.llm.maxCallsPerRun,
      config.llm.maxTotalMs,
      config.llm.maxCallsPerModel,
    );
    const llmClients = dryRun
      ? []
      : clientsForStage(
          llmStageClientsFromEnv(env, {
            settings: config.llm,
            usage: llmUsage,
            log,
            ...(llmProvider ? { provider: llmProvider } : {}),
            ...(cli.claudeCodeRun ? { claudeCodeRun: cli.claudeCodeRun } : {}),
          }),
          "select",
        );
    const chooser = llmClients.length > 0 ? createLlmTopicChooser(llmClients) : undefined;
    const selectStages = createSelectStages({
      env,
      configPath: values.config,
      now,
      chooser,
      usage: llmUsage,
      store,
      inboxStore: cli.inbox,
      inboxVault: localInbox,
      ...(cli.fetch ? { fetch: cli.fetch } : {}),
      ...(givenRunId === undefined && command === "generate"
        ? { runIdFor: (topicKey: string) => buildRunId(now(), topicKey) }
        : {}),
    });
    // 実装した段階に差し替える (テストでは `cli.stages` で全体を差し替えられる)
    const replaced: Partial<Record<StageName, StageDefinition>> = {
      collect: selectStages.collect,
      select: selectStages.select,
      script: createScriptStage({
        env,
        llm: config.llm,
        usage: llmUsage,
        ...(llmProvider ? { provider: llmProvider } : {}),
        ...(cli.claudeCodeRun ? { claudeCodeRun: cli.claudeCodeRun } : {}),
        ...(values["inbox-body"] && localInbox
          ? {
              memoBody: (topic) =>
                loadMemoBody({ dir: localInbox.dir, topicKey: topic.key, note: localInbox.note }),
            }
          : {}),
      }),
      synth: createSynthStage({ ...(cli.fetch ? { fetch: cli.fetch } : {}) }),
      render: createRenderStage(cli.render),
      plan: createPlanStage(),
      upload: createUploadStage({
        env,
        now,
        store,
        ...(loadHistory ? { loadHistory } : {}),
      }),
      record: createRecordStage({ store, now }),
    };
    const defaultStages = PIPELINE_STAGES.map((stage) => replaced[stage.name] ?? stage);
    const stages = (cli.stages ?? defaultStages).filter((stage) => allowed.includes(stage.name));
    const run = (runId: string, range: { from?: StageName; to?: StageName }) =>
      runStages({
        stages,
        ...range,
        now,
        ctx: { runId, runDir: join(config.runsDir, runId), config, dryRun, log },
      });

    let runId = givenRunId ?? provisionalId;
    const results = [];
    if (givenRunId === undefined) {
      // 題材が決まるまでは、日付だけの仮の ID で collect・select を動かす
      const stopsEarly =
        to !== undefined && STAGE_NAMES.indexOf(to) < STAGE_NAMES.indexOf("select");
      log(`runId (仮): ${runId}`);
      results.push(
        ...(await run(runId, { ...(from ? { from } : {}), to: stopsEarly ? to : "select" })),
      );
      if (!stopsEarly) {
        const topic = Topic.parse(
          JSON.parse(await readFile(join(config.runsDir, runId, "topic.json"), "utf8")),
        );
        const decided = buildRunId(now(), topic.key);
        const adopted = await adoptRunDir({
          runsDir: config.runsDir,
          provisionalId: runId,
          runId: decided,
          now: now(),
        });
        runId = decided;
        if (adopted === "existing") log("同じ日に同じ題材の実行があるので、その続きから動かします");
        if (to !== "select") {
          results.push(...(await run(runId, to ? { to } : {})));
        }
      }
    } else {
      if (command === "publish") {
        try {
          results.push(...(await run(runId, { ...(from ? { from } : {}), ...(to ? { to } : {}) })));
        } finally {
          // artifact に入れるのは、再開用の URL を外した記録だけ
          await writePublicUploadRecord(join(config.runsDir, runId));
        }
      } else {
        results.push(...(await run(runId, { ...(from ? { from } : {}), ...(to ? { to } : {}) })));
      }
    }
    log(`runId: ${runId}`);
    await writeStepOutputs(env, { run_id: runId });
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
