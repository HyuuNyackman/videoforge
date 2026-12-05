import type { LlmStage } from "./models.js";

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
  /** ログに出す名前 (`gemini`・`claude`) */
  readonly id: string;
  readonly model: string;
  /**
   * 出力が検証に落ちたとき、同じモデルに作り直させる回数。省くと 0 (次のモデルへ回すだけ)。
   * 手元の `claude -p` だけが 1 を宣言する。
   */
  readonly invalidOutputRetries?: number;
  generateJson(request: LlmRequest): Promise<string>;
}

/** 429 の種類。`exhausted` は 1 日の枠の使い切り (その実行では、そのモデルを使わない)、`rate` は 1 分あたりなどの上限 */
export type QuotaKind = "exhausted" | "rate";

export class LlmError extends Error {
  override name = "LlmError";
  /** HTTP のステータス (応答があったときだけ) */
  readonly status: number | undefined;
  /** スキーマが複雑すぎるなどで、API がスキーマを受け付けなかった (JSON モードなら通るかもしれない) か */
  readonly schemaRejected: boolean;
  /** 429 の種類。`exhausted` のモデルは、その実行では呼ばない。429 以外は省く */
  readonly quota: QuotaKind | undefined;

  constructor(
    message: string,
    options: ErrorOptions & {
      status?: number;
      schemaRejected?: boolean;
      quota?: QuotaKind;
    } = {},
  ) {
    super(message, options);
    this.status = options.status;
    this.schemaRejected = options.schemaRejected ?? false;
    this.quota = options.quota;
  }
}

/** Claude の effort (`output_config.effort`) */
export type ClaudeEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** モデルごとの設定 */
export interface ModelSettings {
  /** Gemini の thinking の水準 (`low` など)。省くとモデルの既定 */
  thinkingLevel?: string | undefined;
  /** Claude の effort。省くとモデルの既定 (`medium`) */
  effort?: ClaudeEffort | undefined;
  /** 1 回の呼び出しを待つ上限 (ミリ秒)。省くと既定 */
  timeoutMs?: number | undefined;
}

/** LLM の設定 (`config/videoforge.json` の `llm`) */
export interface LlmSettings {
  /** 使うモデルの API 名を、使う順に並べる。名前の頭 (`gemini-`・`claude-`) で提供元を決める */
  modelOrder: readonly string[];
  /** 段ごとのモデルの順。書いていない段は `modelOrder` を使う */
  stageModelOrder: Readonly<Partial<Record<LlmStage, readonly string[]>>>;
  models: Readonly<Record<string, ModelSettings>>;
  /** 段ごとに、モデルの設定 (`models`) を上書きする。書いていない段は `models` のまま */
  stageModels: Readonly<Partial<Record<LlmStage, Readonly<Record<string, ModelSettings>>>>>;
  /** 1 回の実行で LLM を呼ぶ回数の上限 (API を実際に呼んだ回数) */
  maxCallsPerRun: number;
  /** 1 回の実行で、1 つのモデルを呼ぶ回数の上限。1 日の無料枠 (モデルごと) を使い切らないための歯止め */
  maxCallsPerModel: number;
  /** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒) */
  maxTotalMs: number;
  /**
   * 手元の `claude -p` で、段ごとに使うモデル (`sonnet`・`haiku` などの別名か、モデルの名前)。
   * 書いていない段は `CLAUDE_CODE_STAGE_MODELS` の既定。
   */
  claudeCodeModels?: Readonly<Partial<Record<LlmStage, string>>>;
  /** 手元の `claude -p` で、出力が検査に落ちたとき同じモデルに作り直させる回数 (合計は 1 + この回数) */
  claudeCodeRetries?: number;
}

/** テストで差し替えられる `fetch`。 */
export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;
