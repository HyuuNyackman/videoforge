import { createGeminiClient } from "./gemini.js";
import {
  DEFAULT_GEMINI_MODELS,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MODEL_SETTINGS,
  DEFAULT_RETRY_POLICY,
} from "./models.js";
import { LlmUsage, withRetry } from "./retry.js";
import type { FetchFn, LlmClient, LlmSettings } from "./types.js";

export interface LlmClientOptions {
  /** 設定の `llm`。省くと既定 (モデルの順・thinking・タイムアウト・やり直し) */
  settings?: Partial<LlmSettings>;
  /** 呼んだ回数を数える。選定と台本で同じものを渡すと、上限を共有する。省くと、この呼び出しだけの上限 */
  usage?: LlmUsage;
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
}

/**
 * 環境変数のキーから、使えるクライアントを使う順に作る。
 * Gemini は `geminiModels` の順に 1 モデル 1 クライアント。無料枠の回数がモデルごとに別なので、
 * 一時的な失敗は同じモデルで待ってやり直し、それでもだめなら次のモデルへ回る。
 * キーがないときは作らない (空の配列)。
 */
export function llmClientsFromEnv(
  env: Record<string, string | undefined>,
  options: LlmClientOptions = {},
): LlmClient[] {
  if (!env.GEMINI_API_KEY) {
    options.log?.("GEMINI_API_KEY がないので Gemini は使いません");
    return [];
  }
  const settings = options.settings ?? {};
  const retry = settings.retry ?? DEFAULT_RETRY_POLICY;
  const usage = options.usage ?? new LlmUsage(settings.maxCallsPerRun ?? DEFAULT_MAX_CALLS_PER_RUN);
  const modelSettings = settings.models ?? DEFAULT_MODEL_SETTINGS;
  return (settings.geminiModels ?? DEFAULT_GEMINI_MODELS).map((model) =>
    withRetry(
      createGeminiClient({
        apiKey: env.GEMINI_API_KEY!,
        model,
        thinkingLevel: modelSettings[model]?.thinkingLevel,
        timeoutMs: modelSettings[model]?.timeoutMs,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      }),
      {
        policy: retry,
        usage,
        ...(options.sleep ? { sleep: options.sleep } : {}),
        ...(options.now ? { now: options.now } : {}),
        ...(options.log ? { log: options.log } : {}),
      },
    ),
  );
}
