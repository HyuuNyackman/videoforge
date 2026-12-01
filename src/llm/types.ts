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
  /** JSON モードのとき、形の説明に足す注意 (使える値の一覧など) */
  jsonModeNotes?: readonly string[];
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

/** 429 の種類 */
export type QuotaKind = "exhausted" | "rate";

export class LlmError extends Error {
  override name = "LlmError";
  /** 待ってやり直せば通るかもしれない失敗 (503・429・タイムアウト・接続の失敗) か */
  readonly retryable: boolean;
  /** HTTP のステータス (応答があったときだけ) */
  readonly status: number | undefined;
  /** スキーマが複雑すぎるなどで、API がスキーマを受け付けなかった (JSON モードなら通るかもしれない) か */
  readonly schemaRejected: boolean;
  /**
   * 429 の種類。`exhausted` は 1 日の枠の使い切り (その実行では、そのモデルを使わない)、
   * `rate` は 1 分あたりなどの上限 (待てば通る)。429 以外は省く。
   */
  readonly quota: QuotaKind | undefined;
  /** 429 の応答が示した待ち時間 (ミリ秒)。`rate` のときだけ */
  readonly retryDelayMs: number | undefined;

  constructor(
    message: string,
    options: ErrorOptions & {
      retryable?: boolean;
      status?: number;
      schemaRejected?: boolean;
      quota?: QuotaKind;
      retryDelayMs?: number;
    } = {},
  ) {
    super(message, options);
    this.retryable = options.retryable ?? false;
    this.status = options.status;
    this.schemaRejected = options.schemaRejected ?? false;
    this.quota = options.quota;
    this.retryDelayMs = options.retryDelayMs;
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
  /** 1 つのモデルで一時的に失敗したとき、同じモデルでやり直す前に 1 回だけ待つ時間 (ミリ秒) */
  retryWaitMs: number;
  /** モデルを順に試す周の数。すべてのモデルがだめなら、間を空けてもう一周する */
  rounds: number;
  /** 周と周の間に待つ時間 (ミリ秒) */
  roundGapMs: number;
}

/** LLM の設定 (`config/videoforge.json` の `llm`) */
export interface LlmSettings {
  geminiModels: readonly string[];
  models: Readonly<Record<string, ModelSettings>>;
  retry: RetryPolicy;
  /** 1 回の実行で LLM を呼ぶ回数の上限 (やり直しを含む。API を実際に呼んだ回数) */
  maxCallsPerRun: number;
  /** 1 回の実行で、1 つのモデルを呼ぶ回数の上限。1 日の無料枠 (モデルごと) を使い切らないための歯止め */
  maxCallsPerModel: number;
  /** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒。呼び出しと待ちを含む) */
  maxTotalMs: number;
}

/** テストで差し替えられる `fetch`。 */
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
