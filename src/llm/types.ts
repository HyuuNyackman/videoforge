/** LLM の呼び出しの入力。構造化出力 (JSON スキーマで縛った JSON) だけを扱う。 */
export interface LlmRequest {
  system: string;
  prompt: string;
  /** 出力を縛る JSON スキーマ (`toLlmJsonSchema` を通したもの) */
  jsonSchema: Record<string, unknown>;
  /** スキーマの名前 */
  schemaName: string;
  /**
   * 出力の縛り方。`schema` (既定) はスキーマを API に渡す。`json` はスキーマを渡さず、JSON の出力だけを指定し、
   * 形はプロンプトで伝える (スキーマが API に断られたときの次善の策)。
   */
  responseMode?: ResponseMode;
}

/** 構造化出力の形。`schema` は簡単にしたスキーマを渡す、`json` は JSON モード。 */
export type ResponseMode = "schema" | "json";

/**
 * LLM のクライアント。返すのは JSON の文字列で、検証 (Zod) は呼ぶ側が行う。
 * 通信の失敗・HTTP のエラー・途中で切れた出力は `LlmError` を投げる。
 */
export interface LlmClient {
  /** ログに出す名前 (`gemini`) */
  readonly id: string;
  readonly model: string;
  generateJson(request: LlmRequest): Promise<string>;
}

export class LlmError extends Error {
  override name = "LlmError";
  /** 待ってやり直せば通るかもしれない失敗 (503・429・タイムアウト・接続の失敗) か */
  readonly retryable: boolean;
  /** HTTP のステータス (応答があったときだけ) */
  readonly status: number | undefined;
  /** スキーマが複雑すぎるなどで、API がスキーマを受け付けなかった (JSON モードなら通るかもしれない) か */
  readonly schemaRejected: boolean;

  constructor(
    message: string,
    options: ErrorOptions & { retryable?: boolean; status?: number; schemaRejected?: boolean } = {},
  ) {
    super(message, options);
    this.retryable = options.retryable ?? false;
    this.status = options.status;
    this.schemaRejected = options.schemaRejected ?? false;
  }
}

/** HTTP のステータスのうち、待ってやり直す価値があるもの (要求の時間切れ・上限・サーバー側の失敗) */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** モデルごとの設定 */
export interface ModelSettings {
  /** Gemini の thinking の水準 (`low` など)。省くとモデルの既定 */
  thinkingLevel?: string | undefined;
  /** 1 回の呼び出しを待つ上限 (ミリ秒)。省くと既定 */
  timeoutMs?: number | undefined;
}

/** 一時的な失敗のやり直しの設定 */
export interface RetryPolicy {
  /** やり直す前に待つ時間 (ミリ秒)。長さがやり直す回数 */
  waitsMs: readonly number[];
  /** 1 回の依頼のうち、1 つのモデルに使える合計の時間の上限 (ミリ秒)。次の待ちを入れるとこれを超えるなら、やり直さず次のモデルへ */
  maxMsPerModel: number;
}

/** LLM の設定 (`config/videoforge.json` の `llm`) */
export interface LlmSettings {
  geminiModels: readonly string[];
  models: Readonly<Record<string, ModelSettings>>;
  retry: RetryPolicy;
  /** 1 回の実行で LLM を呼ぶ回数の上限 (やり直しを含む) */
  maxCallsPerRun: number;
}

/** テストで差し替えられる `fetch`。 */
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
