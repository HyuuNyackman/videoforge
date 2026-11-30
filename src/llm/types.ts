/** LLM の呼び出しの入力。構造化出力 (JSON スキーマで縛った JSON) だけを扱う。 */
export interface LlmRequest {
  system: string;
  prompt: string;
  /** 出力を縛る JSON スキーマ (`toLlmJsonSchema` を通したもの) */
  jsonSchema: Record<string, unknown>;
  /** スキーマの名前 (Groq の `json_schema.name` に使う) */
  schemaName: string;
}

/**
 * LLM のクライアント。返すのは JSON の文字列で、検証 (Zod) は呼ぶ側が行う。
 * 通信の失敗・HTTP のエラー・途中で切れた出力は `LlmError` を投げる。
 */
export interface LlmClient {
  /** ログに出す名前 (`gemini`・`groq`) */
  readonly id: string;
  readonly model: string;
  generateJson(request: LlmRequest): Promise<string>;
}

export class LlmError extends Error {
  override name = "LlmError";
}

/** テストで差し替えられる `fetch`。 */
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
