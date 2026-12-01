import { postJson } from "./http.js";
import { DEFAULT_GEMINI_MODELS, GEMINI_ENDPOINT } from "./models.js";
import { LlmError, type FetchFn, type LlmClient, type LlmRequest } from "./types.js";

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  /** thinking の水準 (`low` など)。省くとモデルの既定 */
  thinkingLevel?: string | undefined;
  /** 1 回の呼び出しを待つ上限 (ミリ秒) */
  timeoutMs?: number | undefined;
  fetch?: FetchFn;
}

interface GeminiResponse {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
}

/**
 * Gemini の `generateContent` (REST)。スキーマは `generationConfig.responseFormat.text` に渡す
 * (公式の構造化出力のページの形。確かめた日: 2026-11-30)。
 * thinking の水準は `generationConfig.thinkingConfig.thinkingLevel` (小文字の `low` など。公式の thinking の
 * ページで確かめた日: 2026-12-01)。
 */
export function createGeminiClient(options: GeminiOptions): LlmClient {
  const model = options.model ?? DEFAULT_GEMINI_MODELS[0]!;
  const fetchFn = options.fetch ?? fetch;
  return {
    id: "gemini",
    model,
    async generateJson(request: LlmRequest): Promise<string> {
      const data = (await postJson(
        "Gemini",
        `${GEMINI_ENDPOINT}/${model}:generateContent`,
        { "x-goog-api-key": options.apiKey },
        {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: "user", parts: [{ text: request.prompt }] }],
          generationConfig: {
            ...(options.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } }
              : {}),
            responseFormat: {
              text: { mimeType: "APPLICATION_JSON", schema: request.jsonSchema },
            },
          },
        },
        fetchFn,
        options.timeoutMs,
      )) as GeminiResponse;
      const candidate = data.candidates?.[0];
      if (candidate?.finishReason !== undefined && candidate.finishReason !== "STOP") {
        throw new LlmError(`Gemini: 出力が最後まで出ませんでした (${candidate.finishReason})`);
      }
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => part.thought !== true)
        .map((part) => part.text ?? "")
        .join("");
      if (text === "") throw new LlmError("Gemini: 出力が空です");
      return text;
    },
  };
}
