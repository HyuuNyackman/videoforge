import { postJson } from "./http.js";
import { GROQ_ENDPOINT, GROQ_MODEL } from "./models.js";
import { LlmError, type FetchFn, type LlmClient, type LlmRequest } from "./types.js";

export interface GroqOptions {
  apiKey: string;
  model?: string;
  fetch?: FetchFn;
}

interface GroqResponse {
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
}

/**
 * Groq の chat completions (OpenAI 互換)。`strict: false` (できる範囲で従う) で渡し、
 * 形の保証は呼ぶ側の Zod の検証に任せる (`strict: true` は任意の項目を許さないため)。
 */
export function createGroqClient(options: GroqOptions): LlmClient {
  const model = options.model ?? GROQ_MODEL;
  const fetchFn = options.fetch ?? fetch;
  return {
    id: "groq",
    model,
    async generateJson(request: LlmRequest): Promise<string> {
      const data = (await postJson(
        "Groq",
        GROQ_ENDPOINT,
        { authorization: `Bearer ${options.apiKey}` },
        {
          model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: request.schemaName, strict: false, schema: request.jsonSchema },
          },
        },
        fetchFn,
      )) as GroqResponse;
      const choice = data.choices?.[0];
      if (choice?.finish_reason !== undefined && choice.finish_reason !== "stop") {
        throw new LlmError(`Groq: 出力が最後まで出ませんでした (${choice.finish_reason})`);
      }
      const text = choice?.message?.content ?? "";
      if (text === "") throw new LlmError("Groq: 出力が空です");
      return text;
    },
  };
}
