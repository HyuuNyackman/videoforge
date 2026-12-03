import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_HAIKU_MODEL, CLAUDE_MAX_TOKENS, LLM_TIMEOUT_MS } from "./models.js";
import { describeJsonShape } from "./schema.js";
import {
  LlmError,
  type ClaudeEffort,
  type FetchFn,
  type LlmClient,
  type LlmRequest,
} from "./types.js";

export interface ClaudeOptions {
  apiKey: string;
  model?: string;
  /** effort (`output_config.effort`)。省くとモデルの既定 (`medium`) */
  effort?: ClaudeEffort | undefined;
  /** 1 回の呼び出しを待つ上限 (ミリ秒) */
  timeoutMs?: number | undefined;
  /** 応答の入出力のトークン数を受け取る (成功しても、途中で切れても呼ぶ) */
  onUsage?: ((usage: { inputTokens: number; outputTokens: number }) => void) | undefined;
  /** テストで差し替える */
  fetch?: FetchFn;
}

/**
 * Claude の構造化出力が受け付ける形にする。入力は `toLlmJsonSchema` を通した簡単なスキーマで、
 * 値の制約はすでに外れている。足すのは、オブジェクトごとの `additionalProperties: false` だけ
 * (公式の構造化出力のページ、確かめた日: 2026-12-03。オブジェクトには必須)。
 * 外した制約は、受け取ったあとに Zod で検証する。
 */
export function toClaudeJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node === null || typeof node !== "object") return node;
    const source = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(source)) {
      if (key === "properties") {
        // 項目の名前は、キーワードと同じ名前でも書き換えない
        const properties: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(child as Record<string, unknown>)) {
          properties[name] = walk(value);
        }
        out[key] = properties;
      } else {
        out[key] = walk(child);
      }
    }
    if (source["type"] === "object") out["additionalProperties"] = false;
    return out;
  };
  return walk(schema) as Record<string, unknown>;
}

/** SDK のエラーを `LlmError` にする。メッセージは 200 字までで、キーは含まれない */
function toLlmError(error: unknown): unknown {
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new LlmError("Claude: 時間切れになりました", { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new LlmError("Claude: 通信に失敗しました", { cause: error });
  }
  if (error instanceof Anthropic.APIError) {
    const kind =
      error instanceof Anthropic.RateLimitError
        ? "上限 (429)"
        : error instanceof Anthropic.InternalServerError
          ? "サーバー側の失敗"
          : error instanceof Anthropic.AuthenticationError ||
              error instanceof Anthropic.PermissionDeniedError
            ? "認証"
            : error instanceof Anthropic.BadRequestError
              ? "要求が不正"
              : "エラー";
    return new LlmError(
      `Claude: HTTP ${error.status ?? "?"} ${kind} ${error.message.slice(0, 200)}`,
      {
        cause: error,
        ...(error.status !== undefined ? { status: error.status } : {}),
      },
    );
  }
  return error;
}

/**
 * Claude の Messages API (公式の TypeScript SDK `@anthropic-ai/sdk`)。確かめた日: 2026-12-03。
 * - スキーマは `output_config.format` (`json_schema`) に渡す。古い `output_format` は使わない。
 * - thinking は adaptive が既定なので指定しない。深さは `output_config.effort`。
 *   `temperature` などのサンプリングの値は、このモデルではエラーになるので送らない。
 * - SDK の自動のやり直しは 0 回にする。順の制御 (次のモデルへ回す) は呼ぶ側が行う。
 * - 答えは `text` のブロックだけを集める (thinking のブロックが前に付くことがある)。
 *   `stop_reason` が `end_turn` 以外 (`max_tokens`・`refusal` など) なら、失敗として扱う。
 */
export function createClaudeClient(options: ClaudeOptions): LlmClient {
  const model = options.model ?? CLAUDE_HAIKU_MODEL;
  const timeoutMs = options.timeoutMs ?? LLM_TIMEOUT_MS;
  const anthropic = new Anthropic({
    apiKey: options.apiKey,
    maxRetries: 0,
    timeout: timeoutMs,
    ...(options.fetch ? { fetch: options.fetch as unknown as typeof fetch } : {}),
  });
  return {
    id: "claude",
    model,
    async generateJson(request: LlmRequest): Promise<string> {
      const jsonMode = request.responseMode === "json";
      const prompt = jsonMode
        ? `${request.prompt}\n\n${describeJsonShape(request.jsonSchema, request.jsonModeNotes)}`
        : request.prompt;
      const format = jsonMode
        ? undefined
        : { type: "json_schema" as const, schema: toClaudeJsonSchema(request.jsonSchema) };
      const outputConfig =
        options.effort || format
          ? { ...(options.effort ? { effort: options.effort } : {}), ...(format ? { format } : {}) }
          : undefined;
      let message: Anthropic.Message;
      try {
        message = await anthropic.messages.create(
          {
            model,
            max_tokens: CLAUDE_MAX_TOKENS,
            system: request.system,
            messages: [{ role: "user", content: prompt }],
            ...(outputConfig ? { output_config: outputConfig } : {}),
          },
          { timeout: timeoutMs },
        );
      } catch (error) {
        throw toLlmError(error);
      }
      options.onUsage?.({
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
      });
      if (message.stop_reason === "refusal") {
        throw new LlmError("Claude: 出力を断られました (refusal)");
      }
      if (message.stop_reason !== "end_turn") {
        throw new LlmError(`Claude: 出力が最後まで出ませんでした (${message.stop_reason})`);
      }
      const text = message.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      if (text === "") throw new LlmError("Claude: 出力が空です");
      return text;
    },
  };
}
