import { createGeminiClient } from "./gemini.js";
import { createGroqClient } from "./groq.js";
import type { FetchFn, LlmClient } from "./types.js";

/**
 * 環境変数のキーから、使えるクライアントを Gemini → Groq の順で作る。
 * キーのないものは作らない (全部ないときは空の配列)。
 */
export function llmClientsFromEnv(
  env: Record<string, string | undefined>,
  options: { fetch?: FetchFn; log?: (message: string) => void } = {},
): LlmClient[] {
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};
  const clients: LlmClient[] = [];
  if (env.GEMINI_API_KEY) {
    clients.push(createGeminiClient({ apiKey: env.GEMINI_API_KEY, ...fetchOption }));
  } else {
    options.log?.("GEMINI_API_KEY がないので Gemini は使いません");
  }
  if (env.GROQ_API_KEY) {
    clients.push(createGroqClient({ apiKey: env.GROQ_API_KEY, ...fetchOption }));
  } else {
    options.log?.("GROQ_API_KEY がないので Groq は使いません");
  }
  return clients;
}
