import { createClaudeClient } from "./claude.js";
import { createGeminiClient } from "./gemini.js";
import { LlmUsage, withLimits } from "./guard.js";
import {
  DEFAULT_MAX_CALLS_PER_MODEL,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MAX_TOTAL_MS,
  DEFAULT_MODEL_ORDER,
  DEFAULT_MODEL_SETTINGS,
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

/**
 * 環境変数のキーから、使えるクライアントを使う順に作る。
 * `modelOrder` (既定は Gemini 4 Hydrogen → Gemini 3.8 Flash → Claude Haiku 5.5) の順に、1 モデル 1 クライアント。
 * 各クライアントは 1 回の呼び出しにつき 1 度だけ試す。失敗したら、呼ぶ側が次のクライアントへ回す。
 * キーがない提供元のモデルは飛ばして、警告を出す。1 つも作れないときは空の配列。
 */
export function llmClientsFromEnv(
  env: Record<string, string | undefined>,
  options: LlmClientOptions = {},
): LlmClient[] {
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
  const clients: LlmClient[] = [];
  for (const model of settings.modelOrder ?? DEFAULT_MODEL_ORDER) {
    const provider = providerOf(model);
    if (provider === "gemini") {
      if (!env.GEMINI_API_KEY) {
        warnOnce("警告: GEMINI_API_KEY がないので Gemini は使いません");
        continue;
      }
      clients.push(
        withLimits(
          createGeminiClient({
            apiKey: env.GEMINI_API_KEY,
            model,
            thinkingLevel: modelSettings[model]?.thinkingLevel,
            timeoutMs: modelSettings[model]?.timeoutMs,
            ...(options.fetch ? { fetch: options.fetch } : {}),
          }),
          limitOptions,
        ),
      );
    } else if (provider === "anthropic") {
      if (!env.ANTHROPIC_API_KEY) {
        warnOnce("警告: ANTHROPIC_API_KEY がないので Claude は使いません");
        continue;
      }
      clients.push(
        withLimits(
          createClaudeClient({
            apiKey: env.ANTHROPIC_API_KEY,
            model,
            effort: modelSettings[model]?.effort,
            timeoutMs: modelSettings[model]?.timeoutMs,
            onUsage: ({ inputTokens, outputTokens }) => {
              usage.addTokens(inputTokens, outputTokens);
              options.log?.(
                `llm: claude:${model} の使用量 入力 ${inputTokens} / 出力 ${outputTokens} トークン (概算 $${estimateClaudeCostUsd(inputTokens, outputTokens).toFixed(4)})`,
              );
            },
            ...(options.claudeFetch ? { fetch: options.claudeFetch } : {}),
          }),
          limitOptions,
        ),
      );
    } else {
      warnOnce(`警告: 提供元が分からないモデルは使いません: ${model}`);
    }
  }
  return clients;
}
