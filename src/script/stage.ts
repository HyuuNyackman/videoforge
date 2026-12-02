import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StageDefinition } from "../core/runner.js";
import { Topic } from "../core/types.js";
import {
  DEFAULT_MAX_CALLS_PER_MODEL,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MAX_TOTAL_MS,
  llmClientsFromEnv,
  llmSince,
  LlmUsage,
  type FetchFn,
  type LlmClient,
  type LlmSettings,
} from "../llm/index.js";
import {
  DEFAULT_DICTIONARY_PATH,
  loadPronunciationDictionary,
} from "../speech/dictionary/index.js";
import { checkScript, DEFAULT_SCRIPT_POLICY_PATH, loadScriptPolicy } from "./check.js";
import { fixtureScript } from "./fixture.js";
import { generateScript, ScriptGenerationError, type GeneratedScript } from "./generate.js";
import { PROMPT_VERSION } from "./prompt.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";

export const TOPIC_FILE = "topic.json";
export const SCRIPT_FILE = "script.json";
export const SCRIPT_CHECK_FILE = "script.check.json";
export const PRONUNCIATION_REPORT_FILE = "pronunciation-report.json";

export interface ScriptStageDeps {
  /** `GEMINI_API_KEY` を読む。dry-run では読まない */
  env: Record<string, string | undefined>;
  dictionaryPath?: string;
  /** 台本の検査の設定のファイル。省くと `config/script-policy.json` */
  policyPath?: string;
  fetch?: FetchFn;
  /** 設定の `llm` (モデルの順・thinking・タイムアウト・やり直し)。省くと既定 */
  llm?: Partial<LlmSettings>;
  /** 選定と共有する、LLM を呼んだ回数の記録。省くと台本だけで数える */
  usage?: LlmUsage;
  /** やり直しの待ち。テストで時間を進めるときに差し替える */
  sleep?: (ms: number) => Promise<void>;
  /** テストで LLM のクライアントを差し替える (指定すると env は見ない) */
  clients?: readonly LlmClient[];
}

function clientsForRun(
  deps: ScriptStageDeps,
  usage: LlmUsage,
  log: (m: string) => void,
): LlmClient[] {
  if (deps.clients) return [...deps.clients];
  const clients = llmClientsFromEnv(deps.env, {
    log,
    ...(deps.llm ? { settings: deps.llm } : {}),
    usage,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  if (clients.length === 0) {
    throw new ScriptGenerationError("GEMINI_API_KEY が要ります");
  }
  return clients;
}

/** `script` の段階。dry-run では API を呼ばず、決まった台本 (fixture) を返す。 */
export function createScriptStage(deps: ScriptStageDeps): StageDefinition {
  const usage =
    deps.usage ??
    new LlmUsage(
      deps.llm?.maxCallsPerRun ?? DEFAULT_MAX_CALLS_PER_RUN,
      deps.llm?.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS,
      deps.llm?.maxCallsPerModel ?? DEFAULT_MAX_CALLS_PER_MODEL,
    );
  return {
    name: "script",
    inputs: [TOPIC_FILE],
    outputs: [SCRIPT_FILE, SCRIPT_CHECK_FILE, PRONUNCIATION_REPORT_FILE],
    hashExtra: (ctx) =>
      `${PROMPT_VERSION}:${ctx.dryRun}:${ctx.config.timeline.shortsTargetMs}:${ctx.config.timeline.charsPerSecond}`,
    run: async (ctx) => {
      const usageBefore = usage.snapshot();
      const topic = Topic.parse(JSON.parse(await readFile(join(ctx.runDir, TOPIC_FILE), "utf8")));
      const dictionary = await loadPronunciationDictionary(
        deps.dictionaryPath ?? DEFAULT_DICTIONARY_PATH,
      );

      const policy = await loadScriptPolicy(deps.policyPath ?? DEFAULT_SCRIPT_POLICY_PATH);

      let result: GeneratedScript;
      if (ctx.dryRun) {
        const fixture = fixtureScript(topic.key);
        const review = reviewPronunciations(fixture, dictionary);
        result = {
          script: { ...fixture, pronunciations: review.proposals },
          check: checkScript(fixture, topic, policy),
          report: toReport(review),
          client: "fixture",
          model: "fixture",
          attempts: 0,
          promptVersion: PROMPT_VERSION,
          warnings: [],
        };
      } else {
        result = await generateScript({
          clients: clientsForRun(deps, usage, ctx.log),
          topic,
          dictionary,
          policy,
          shorts: {
            targetMs: ctx.config.timeline.shortsTargetMs,
            charsPerSecond: ctx.config.timeline.charsPerSecond,
          },
          log: ctx.log,
        });
      }

      await mkdir(ctx.runDir, { recursive: true });
      const write = (name: string, value: unknown) =>
        writeFile(join(ctx.runDir, name), `${JSON.stringify(value, null, 2)}\n`);
      await write(SCRIPT_FILE, result.script);
      await write(SCRIPT_CHECK_FILE, {
        ...result.check,
        client: result.client,
        model: result.model,
        attempts: result.attempts,
        promptVersion: result.promptVersion,
        ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
      });
      await write(PRONUNCIATION_REPORT_FILE, result.report);
      const llm = llmSince(usage, usageBefore);
      const form = llm?.schemaForm === "json" ? "JSON モード" : "簡単なスキーマ";
      ctx.log(
        `script: ${result.client} (${result.model}) で作りました${llm?.schemaForm ? ` (${form})` : ""}。未登録の語 ${result.report.unregistered.length} 件`,
      );
      return llm ? { llm } : {};
    },
  };
}
