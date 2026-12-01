import { createGeminiClient } from "./gemini.js";
import { createGroqClient } from "./groq.js";
import { DEFAULT_GEMINI_MODELS } from "./models.js";
import type { FetchFn, LlmClient } from "./types.js";

/**
 * 環境変数のキーから、使えるクライアントを使う順に作る。
 * Gemini は `geminiModels` の順に 1 モデル 1 クライアント (無料枠の回数がモデルごとに別なので、
 * 上限や障害のときは次のモデルへ回る)。Groq は `GROQ_API_KEY` があるときだけ、最後の予備に足す。
 * キーのないものは作らない (全部ないときは空の配列)。
 */
export function llmClientsFromEnv(
  env: Record<string, string | undefined>,
  options: {
    geminiModels?: readonly string[];
    fetch?: FetchFn;
    log?: (message: string) => void;
  } = {},
): LlmClient[] {
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};
  const clients: LlmClient[] = [];
  if (env.GEMINI_API_KEY) {
    for (const model of options.geminiModels ?? DEFAULT_GEMINI_MODELS) {
      clients.push(createGeminiClient({ apiKey: env.GEMINI_API_KEY, model, ...fetchOption }));
    }
  } else {
    options.log?.("GEMINI_API_KEY がないので Gemini は使いません");
  }
  if (env.GROQ_API_KEY) {
    clients.push(createGroqClient({ apiKey: env.GROQ_API_KEY, ...fetchOption }));
  } else {
    options.log?.("GROQ_API_KEY がないので、最後の予備の Groq は使いません (任意)");
  }
  return clients;
}
