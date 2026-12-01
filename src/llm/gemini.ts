import { postJson } from "./http.js";
import { DEFAULT_GEMINI_MODELS, GEMINI_ENDPOINT } from "./models.js";
import { describeJsonShape } from "./schema.js";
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

/** スキーマが原因の 400 のときのメッセージ (例: "The specified schema produces a constraint that has too many states for serving") */
const SCHEMA_REJECTED = /schema produces a constraint|too many states/i;

function markSchemaRejected(error: unknown): unknown {
  if (error instanceof LlmError && error.status === 400 && SCHEMA_REJECTED.test(error.message)) {
    return new LlmError(error.message, { cause: error, status: 400, schemaRejected: true });
  }
  return error;
}

/**
 * Gemini の `generateContent` (REST)。スキーマは `generationConfig.responseFormat.text` に渡す
 * (公式の構造化出力のページの形。確かめた日: 2026-11-30)。
 * JSON モード (`responseMode: "json"`) は、スキーマを渡さず `generationConfig.responseMimeType` だけを指定し、
 * 形の説明をプロンプトに足す (`responseMimeType` は generateContent の従来からの指定。確かめた日: 2026-12-01)。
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
      const jsonMode = request.responseMode === "json";
      const prompt = jsonMode
        ? `${request.prompt}\n\n${describeJsonShape(request.jsonSchema, request.jsonModeNotes)}`
        : request.prompt;
      const response = await postJson(
        "Gemini",
        `${GEMINI_ENDPOINT}/${model}:generateContent`,
        { "x-goog-api-key": options.apiKey },
        {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            ...(options.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } }
              : {}),
            ...(jsonMode
              ? { responseMimeType: "application/json" }
              : {
                  responseFormat: {
                    text: { mimeType: "APPLICATION_JSON", schema: request.jsonSchema },
                  },
                }),
          },
        },
        fetchFn,
        options.timeoutMs,
      ).catch((error: unknown) => {
        throw markSchemaRejected(error);
      });
      const data = response as GeminiResponse;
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
