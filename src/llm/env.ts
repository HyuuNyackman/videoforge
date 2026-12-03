import { createClaudeClient } from "./claude.js";
import { createGeminiClient } from "./gemini.js";
import { LlmUsage, withLimits } from "./guard.js";
import {
  DEFAULT_MAX_CALLS_PER_MODEL,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MAX_TOTAL_MS,
  DEFAULT_MODEL_ORDER,
  DEFAULT_MODEL_SETTINGS,
  DEFAULT_STAGE_MODEL_ORDER,
  LLM_STAGES,
  type LlmStage,
  estimateClaudeCostUsd,
  providerOf,
} from "./models.js";
import type { FetchFn, LlmClient, LlmSettings } from "./types.js";

export interface LlmClientOptions {
  /** 設定の `llm`。省くと既定 (モデルの順・thinking・effort・タイムアウト) */
  settings?: Partial<LlmSettings>;
  /** 呼んだ回数を数える。選定と台本で同じものを渡すと、上限を共有する。省くと、この呼び出しだけの上限 */
  usage?: LlmUsage;
  /** Gemini の呼び出しに使う `fetch` (テストで差し替える) */
  fetch?: FetchFn;
  /** Claude の呼び出しに使う `fetch` (テストで差し替える) */
  claudeFetch?: FetchFn;
  now?: () => number;
  log?: (message: string) => void;
}

/** 段ごとのクライアントの並び */
export interface LlmStageClients {
  /** `modelOrder` の順 (段の指定がない段が使う) */
  default: LlmClient[];
  /** `stageModelOrder` に書いた段の順 */
  stages: Partial<Record<LlmStage, LlmClient[]>>;
}

/** その段で使うクライアントの並び */
export function clientsForStage(clients: LlmStageClients, stage: LlmStage): LlmClient[] {
  return clients.stages[stage] ?? clients.default;
}

/**
 * 環境変数のキーから、使えるクライアントを使う順に作る。
 * `modelOrder` (既定は Gemini 4 Hydrogen → Gemini 3.8 Flash → Claude Haiku 5.5) の順に、1 モデル 1 クライアント。
 * `stageModelOrder` に書いた段 (既定は、文を書く段だけ Gemini 4 Hydrogen → Claude Sonnet 5.5 → Gemini 3.8 Flash →
 * Claude Haiku 5.5) は、その順を使う。同じモデルのクライアントは、段をまたいで共有する。
 * 各クライアントは 1 回の呼び出しにつき 1 度だけ試す。失敗したら、呼ぶ側が次のクライアントへ回す。
 * キーがない提供元のモデルは飛ばして、警告を出す。
 */
export function llmStageClientsFromEnv(
  env: Record<string, string | undefined>,
  options: LlmClientOptions = {},
): LlmStageClients {
  const settings = options.settings ?? {};
  const usage =
    options.usage ??
    new LlmUsage(
      settings.maxCallsPerRun ?? DEFAULT_MAX_CALLS_PER_RUN,
      settings.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS,
      settings.maxCallsPerModel ?? DEFAULT_MAX_CALLS_PER_MODEL,
    );
  const modelSettings = settings.models ?? DEFAULT_MODEL_SETTINGS;
  const limitOptions = {
    usage,
    ...(options.now ? { now: options.now } : {}),
    ...(options.log ? { log: options.log } : {}),
  };
  const warned = new Set<string>();
  const warnOnce = (message: string) => {
    if (warned.has(message)) return;
    warned.add(message);
    options.log?.(message);
  };
  /** モデルごとに 1 つだけ作る。作れなければ `undefined` (警告は 1 回だけ) */
  const built = new Map<string, LlmClient | undefined>();
  const build = (model: string): LlmClient | undefined => {
    if (built.has(model)) return built.get(model);
    const client = create(model);
    built.set(model, client);
    return client;
  };
  const create = (model: string): LlmClient | undefined => {
    const provider = providerOf(model);
    if (provider === "gemini") {
      if (!env.GEMINI_API_KEY) {
        warnOnce("警告: GEMINI_API_KEY がないので Gemini は使いません");
        return undefined;
      }
      return withLimits(
        createGeminiClient({
          apiKey: env.GEMINI_API_KEY,
          model,
          thinkingLevel: modelSettings[model]?.thinkingLevel,
          timeoutMs: modelSettings[model]?.timeoutMs,
          ...(options.fetch ? { fetch: options.fetch } : {}),
        }),
        limitOptions,
      );
    }
    if (provider === "anthropic") {
      if (!env.ANTHROPIC_API_KEY) {
        warnOnce("警告: ANTHROPIC_API_KEY がないので Claude は使いません");
        return undefined;
      }
      return withLimits(
        createClaudeClient({
          apiKey: env.ANTHROPIC_API_KEY,
          model,
          effort: modelSettings[model]?.effort,
          timeoutMs: modelSettings[model]?.timeoutMs,
          onUsage: ({ inputTokens, outputTokens }) => {
            usage.addTokens(inputTokens, outputTokens);
            const cost = estimateClaudeCostUsd(model, inputTokens, outputTokens);
            options.log?.(
              `llm: claude:${model} の使用量 入力 ${inputTokens} / 出力 ${outputTokens} トークン${cost === undefined ? "" : ` (概算 $${cost.toFixed(4)})`}`,
            );
          },
          ...(options.claudeFetch ? { fetch: options.claudeFetch } : {}),
        }),
        limitOptions,
      );
    }
    warnOnce(`警告: 提供元が分からないモデルは使いません: ${model}`);
    return undefined;
  };
  const clientsFor = (order: readonly string[]): LlmClient[] =>
    order.map(build).filter((client): client is LlmClient => client !== undefined);

  const result: LlmStageClients = {
    default: clientsFor(settings.modelOrder ?? DEFAULT_MODEL_ORDER),
    stages: {},
  };
  const stageOrder = settings.stageModelOrder ?? DEFAULT_STAGE_MODEL_ORDER;
  for (const stage of LLM_STAGES) {
    const order = stageOrder[stage];
    if (order) result.stages[stage] = clientsFor(order);
  }
  return result;
}

/** `modelOrder` の順のクライアント (段の指定は見ない) */
export function llmClientsFromEnv(
  env: Record<string, string | undefined>,
  options: LlmClientOptions = {},
): LlmClient[] {
  return llmStageClientsFromEnv(env, options).default;
}
