import { DEFAULT_MAX_CALLS_PER_MODEL, DEFAULT_MAX_TOTAL_MS } from "./models.js";
import { LlmError, type LlmClient, type LlmRequest, type ResponseMode } from "./types.js";

/** 1 回の実行で LLM を何回呼んだか、何トークン使ったか。選定と台本で 1 つを共有する。 */
export class LlmUsage {
  calls = 0;
  /** 成功した回数 */
  successes = 0;
  /** 最後に成功したモデル */
  lastModel: string | undefined;
  /** 成功したモデルの記録 (成功のたびに足す。段階ごとに切り出す) */
  readonly successLog: string[] = [];
  /** Claude が返した入力・出力のトークン数の合計 */
  inputTokens = 0;
  outputTokens = 0;
  /** 最後に成功した形 (簡単なスキーマか JSON モードか) */
  lastForm: ResponseMode | undefined;
  /** スキーマが API に断られて、JSON モードに落とした回数 */
  jsonModeFallbacks = 0;

  /** LLM に使った時間の合計 (ミリ秒)。呼び出しと待ちを含む */
  elapsedMs = 0;

  /** この実行で 1 日の枠を使い切ったモデル */
  readonly exhaustedModels = new Set<string>();
  /** 使い切りを見つけた、または使い切りのために飛ばしたモデルの記録 (段階ごとに切り出す) */
  readonly exhaustedLog: string[] = [];
  private readonly callsByModel = new Map<string, number>();

  constructor(
    /** API を実際に呼ぶ回数の上限 (選定と台本の合計) */
    readonly maxCalls: number,
    /** 選定と台本を合わせて LLM に使える時間の上限 (ミリ秒) */
    readonly maxTotalMs: number = DEFAULT_MAX_TOTAL_MS,
    /** 1 つのモデルを呼ぶ回数の上限 */
    readonly maxCallsPerModel: number = DEFAULT_MAX_CALLS_PER_MODEL,
  ) {}

  /** トークン数を足す (API がトークン数を返すモデルだけ) */
  addTokens(inputTokens: number, outputTokens: number): void {
    this.inputTokens += inputTokens;
    this.outputTokens += outputTokens;
  }

  /** そのモデルを、この実行で何回呼んだか */
  callsFor(model: string): number {
    return this.callsByModel.get(model) ?? 0;
  }

  /** 1 日の枠を使い切ったモデルとして記録する (見つけたときも、飛ばしたときも呼ぶ) */
  markExhausted(model: string): void {
    this.exhaustedModels.add(model);
    this.exhaustedLog.push(model);
  }

  /** 残りの時間 (ミリ秒)。0 以下なら使い切った */
  remainingMs(): number {
    return this.maxTotalMs - this.elapsedMs;
  }

  /** API を呼ぶ直前に 1 回分を数える。全体かモデルごとの上限を超えるなら、数えずに理由を返す */
  reserve(model: string, skipModelLimit = false): "ok" | "run-limit" | "model-limit" {
    if (this.calls >= this.maxCalls) return "run-limit";
    if (!skipModelLimit && this.callsFor(model) >= this.maxCallsPerModel) return "model-limit";
    this.calls++;
    this.callsByModel.set(model, this.callsFor(model) + 1);
    return "ok";
  }

  /** 今の値。段階の前後で引いて、その段階の分を出す */
  snapshot(): {
    calls: number;
    successes: number;
    jsonModeFallbacks: number;
    exhaustedLogLength: number;
    successLogLength: number;
    inputTokens: number;
    outputTokens: number;
  } {
    return {
      exhaustedLogLength: this.exhaustedLog.length,
      successLogLength: this.successLog.length,
      calls: this.calls,
      successes: this.successes,
      jsonModeFallbacks: this.jsonModeFallbacks,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
    };
  }
}

/** 段階の前 (`before`) から今までに使った LLM を、`manifest.json` に残す形にする。呼んでいなければ `undefined` */
export function llmSince(
  usage: LlmUsage | undefined,
  before: ReturnType<LlmUsage["snapshot"]> | undefined,
):
  | {
      /** この段階で最後に成功したモデル */
      model?: string;
      /** この段階で成功したモデル (呼び出しの順。同じモデルは 1 つにまとめる) */
      models?: string[];
      /** Claude が返したトークン数 (使ったときだけ) */
      tokens?: { input: number; output: number };
      schemaForm?: ResponseMode;
      jsonModeFallbacks?: number;
      /** 1 日の枠を使い切り、この段階で飛ばした (または使い切りを見つけた) モデル */
      quotaExhausted?: string[];
      calls: number;
    }
  | undefined {
  if (!usage || !before) return undefined;
  const calls = usage.calls - before.calls;
  const exhausted = [...new Set(usage.exhaustedLog.slice(before.exhaustedLogLength))];
  if (calls === 0 && exhausted.length === 0) return undefined;
  const succeeded = usage.successes > before.successes;
  const model = succeeded ? usage.lastModel : undefined;
  const models = [...new Set(usage.successLog.slice(before.successLogLength))];
  const input = usage.inputTokens - before.inputTokens;
  const output = usage.outputTokens - before.outputTokens;
  const fallbacks = usage.jsonModeFallbacks - before.jsonModeFallbacks;
  return {
    ...(model ? { model } : {}),
    ...(models.length > 0 ? { models } : {}),
    ...(input > 0 || output > 0 ? { tokens: { input, output } } : {}),
    ...(succeeded && usage.lastForm ? { schemaForm: usage.lastForm } : {}),
    ...(fallbacks > 0 ? { jsonModeFallbacks: fallbacks } : {}),
    ...(exhausted.length > 0 ? { quotaExhausted: exhausted } : {}),
    calls,
  };
}

export interface LimitOptions {
  usage: LlmUsage;
  now?: () => number;
  log?: (message: string) => void;
  /**
   * モデルごとの回数の上限を使わない。この上限は Gemini の無料枠 (モデルごと) を守るためのもので、
   * 定額の契約で動く `claude -p` には当てない (同じモデルが複数の段と作り直しで使われるため)。
   */
  skipModelLimit?: boolean;
}

/** 使い切りで飛ばしたことを表す失敗 */
function quotaSkipped(label: string): LlmError {
  return new LlmError(`${label}: 1 日の無料枠を使い切っているので、この実行では使いません`, {
    quota: "exhausted",
  });
}

/** 時間の上限に達したことを表す失敗 */
function budgetError(label: string, usage: LlmUsage): LlmError {
  return new LlmError(
    `${label}: LLM に使える時間の合計の上限 (${Math.round(usage.maxTotalMs / 1000)} 秒) に達したので止めます`,
  );
}

/**
 * クライアントを包み、1 回の実行の上限 (呼ぶ回数・モデルごとの回数・使う時間の合計) を守らせ、使った回数と時間を数える。
 * 失敗しても、同じモデルでやり直さず待たずに投げる。次のモデルへ回すのは呼ぶ側。
 * 429 は本文で見分け、1 日の枠の使い切りは、そのモデルをこの実行では呼ばない (API を呼ばず、回数にも数えない)。
 * スキーマが API に断られたとき (`schemaRejected`) だけは、同じモデルへ JSON モードで 1 回送り直す
 * (別の形の要求で、回数には数える)。同じスキーマ名は、次からは最初から JSON モードで送る。
 */
export function withLimits(client: LlmClient, options: LimitOptions): LlmClient {
  const { usage } = options;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const label = `${client.id}:${client.model}`;
  /** スキーマが断られた `schemaName`。JSON モードで直接送る */
  const jsonOnly = new Set<string>();
  return {
    id: client.id,
    model: client.model,
    ...(client.invalidOutputRetries === undefined
      ? {}
      : { invalidOutputRetries: client.invalidOutputRetries }),
    async generateJson(request: LlmRequest): Promise<string> {
      if (usage.exhaustedModels.has(client.model)) {
        // 使い切ったモデルは、API を呼ばず (回数にも数えず) すぐ次へ回す
        usage.markExhausted(client.model);
        log(`llm: ${label} は 1 日の無料枠を使い切っているので、この実行では使いません`);
        throw quotaSkipped(label);
      }
      let current: LlmRequest = jsonOnly.has(request.schemaName)
        ? { ...request, responseMode: "json" }
        : request;
      for (;;) {
        if (usage.remainingMs() <= 0) throw budgetError(label, usage);
        const reserved = usage.reserve(client.model, options.skipModelLimit);
        if (reserved === "run-limit") {
          throw new LlmError(
            `${label}: 1 回の実行で LLM を呼ぶ回数の上限 (${usage.maxCalls}) に達しました`,
          );
        }
        if (reserved === "model-limit") {
          throw new LlmError(
            `${label}: 1 回の実行で 1 つのモデルを呼ぶ回数の上限 (${usage.maxCallsPerModel}) に達しました`,
          );
        }
        const startedAt = now();
        try {
          const text = await client.generateJson(current);
          usage.elapsedMs += now() - startedAt;
          usage.successes++;
          usage.lastModel = client.model;
          usage.successLog.push(client.model);
          usage.lastForm = current.responseMode ?? "schema";
          return text;
        } catch (error) {
          usage.elapsedMs += now() - startedAt;
          if (
            error instanceof LlmError &&
            error.schemaRejected &&
            (current.responseMode ?? "schema") === "schema"
          ) {
            log(
              `llm: ${label} がスキーマを受け付けませんでした (${error.message})。JSON モードで送り直します`,
            );
            usage.jsonModeFallbacks++;
            jsonOnly.add(request.schemaName);
            current = { ...request, responseMode: "json" };
            continue;
          }
          if (error instanceof LlmError && error.quota === "exhausted") {
            usage.markExhausted(client.model);
            log(
              `llm: ${label} は 1 日の無料枠を使い切りました。この実行では、このモデルを使いません`,
            );
          }
          throw error;
        }
      }
    },
  };
}
