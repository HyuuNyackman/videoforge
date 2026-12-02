import { DEFAULT_MAX_CALLS_PER_MODEL, DEFAULT_MAX_TOTAL_MS } from "./models.js";
import { isWorthWaiting } from "./quota.js";
import {
  LlmError,
  type LlmClient,
  type LlmRequest,
  type ResponseMode,
  type RetryPolicy,
} from "./types.js";

/** 1 回の実行で LLM を何回呼び、何回やり直したか。選定と台本で 1 つを共有する。 */
export class LlmUsage {
  calls = 0;
  retries = 0;
  /** 成功した回数 */
  successes = 0;
  /** 最後に成功したモデル */
  lastModel: string | undefined;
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
  reserve(model: string): "ok" | "run-limit" | "model-limit" {
    if (this.calls >= this.maxCalls) return "run-limit";
    if (this.callsFor(model) >= this.maxCallsPerModel) return "model-limit";
    this.calls++;
    this.callsByModel.set(model, this.callsFor(model) + 1);
    return "ok";
  }

  /** 今の値。段階の前後で引いて、その段階の分を出す */
  snapshot(): {
    calls: number;
    retries: number;
    successes: number;
    jsonModeFallbacks: number;
    exhaustedLogLength: number;
  } {
    return {
      exhaustedLogLength: this.exhaustedLog.length,
      calls: this.calls,
      retries: this.retries,
      successes: this.successes,
      jsonModeFallbacks: this.jsonModeFallbacks,
    };
  }
}

/** 段階の前 (`before`) から今までに使った LLM を、`manifest.json` に残す形にする。呼んでいなければ `undefined` */
export function llmSince(
  usage: LlmUsage | undefined,
  before: ReturnType<LlmUsage["snapshot"]> | undefined,
):
  | {
      model?: string;
      schemaForm?: ResponseMode;
      jsonModeFallbacks?: number;
      /** 1 日の枠を使い切り、この段階で飛ばした (または使い切りを見つけた) モデル */
      quotaExhausted?: string[];
      calls: number;
      retries: number;
    }
  | undefined {
  if (!usage || !before) return undefined;
  const calls = usage.calls - before.calls;
  const exhausted = [...new Set(usage.exhaustedLog.slice(before.exhaustedLogLength))];
  if (calls === 0 && exhausted.length === 0) return undefined;
  const succeeded = usage.successes > before.successes;
  const model = succeeded ? usage.lastModel : undefined;
  const fallbacks = usage.jsonModeFallbacks - before.jsonModeFallbacks;
  return {
    ...(model ? { model } : {}),
    ...(succeeded && usage.lastForm ? { schemaForm: usage.lastForm } : {}),
    ...(fallbacks > 0 ? { jsonModeFallbacks: fallbacks } : {}),
    ...(exhausted.length > 0 ? { quotaExhausted: exhausted } : {}),
    calls,
    retries: usage.retries - before.retries,
  };
}

export interface RetryOptions {
  policy: RetryPolicy;
  usage: LlmUsage;
  /** テストでは時間を進めるものに差し替える */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 使い切りで飛ばしたことを表す、やり直せない失敗 */
function quotaSkipped(label: string): LlmError {
  return new LlmError(`${label}: 1 日の無料枠を使い切っているので、この実行では使いません`, {
    quota: "exhausted",
  });
}

/** 時間の上限に達したことを表す、やり直せない失敗 */
function budgetError(label: string, usage: LlmUsage): LlmError {
  return new LlmError(
    `${label}: LLM に使える時間の合計の上限 (${Math.round(usage.maxTotalMs / 1000)} 秒) に達したので止めます`,
  );
}

/**
 * クライアントを包み、一時的な失敗 (503・1 分あたりの 429・タイムアウト・接続の失敗) のとき、
 * 同じモデルで `retryWaitMs` だけ待って 1 回だけやり直す。それでもだめなら投げて、呼ぶ側が次のモデルへ回る。
 * 429 は本文で見分ける。1 日の枠の使い切りは、やり直さず投げて、そのモデルをこの実行では使わない (2 周目も飛ばす)。
 * 1 分あたりの上限は、応答の `retryDelay` があればその分だけ、なければ `retryWaitMs` 待って 1 回やり直す。
 * 直らない失敗 (400 など) はやり直さず、すぐ投げる。
 * スキーマが API に断られたとき (`schemaRejected`) は、待たずに、同じモデルへ JSON モードで 1 回だけ送り直す。
 * これはやり直しの回数に数えない。同じスキーマ名は、次からは最初から JSON モードで送る。
 * 呼ぶ回数と、使う時間の合計は `usage` の上限まで。超えるときは投げる。
 */
export function withRetry(client: LlmClient, options: RetryOptions): LlmClient {
  const { policy, usage } = options;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const label = `${client.id}:${client.model}`;
  /** スキーマが断られた `schemaName`。JSON モードで直接送る */
  const jsonOnly = new Set<string>();
  return {
    id: client.id,
    model: client.model,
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
      for (let attempt = 0; ; attempt++) {
        if (usage.remainingMs() <= 0) throw budgetError(label, usage);
        const reserved = usage.reserve(client.model);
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
            attempt--;
            continue;
          }
          if (error instanceof LlmError && error.quota === "exhausted") {
            usage.markExhausted(client.model);
            log(
              `llm: ${label} は 1 日の無料枠を使い切りました。この実行では、このモデルをやり直さず、2 周目でも使いません`,
            );
            throw error;
          }
          if (!(error instanceof LlmError) || !error.retryable) throw error;
          const status = error.status ? { status: error.status } : {};
          if (attempt >= 1) {
            throw new LlmError(`${error.message} (1 回やり直しても直りませんでした)`, {
              cause: error,
              retryable: false,
              ...status,
            });
          }
          // 1 分あたりの上限で、応答が待ち時間を示したときは、その分だけ待つ
          const waitMs = error.retryDelayMs ?? policy.retryWaitMs;
          if (!isWorthWaiting(waitMs) || waitMs >= usage.remainingMs()) {
            throw new LlmError(
              `${error.message} (LLM に使える時間の合計の上限を超えるので、やり直しません)`,
              { cause: error, retryable: false, ...status },
            );
          }
          log(
            `llm: ${label} が一時的に失敗しました (${error.message})。${Math.round(waitMs / 1000)} 秒待ってやり直します`,
          );
          usage.retries++;
          const waitStart = now();
          await sleep(waitMs);
          usage.elapsedMs += now() - waitStart;
        }
      }
    },
  };
}

/**
 * 2 周目以降の最初のモデルを包む。最初の呼び出しの前に、周の間の待ち (`roundGapMs`) を入れる。
 * 待ちが残りの時間に収まらないときは、待たずに投げる。
 */
export function withRoundGap(client: LlmClient, options: RetryOptions): LlmClient {
  const { policy, usage } = options;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const label = `${client.id}:${client.model}`;
  return {
    id: client.id,
    model: client.model,
    async generateJson(request: LlmRequest): Promise<string> {
      if (usage.exhaustedModels.has(client.model)) {
        // 使い切ったモデルのために周の間を待たない
        usage.markExhausted(client.model);
        log(`llm: ${label} は 1 日の無料枠を使い切っているので、この実行では使いません`);
        throw quotaSkipped(label);
      }
      if (policy.roundGapMs >= usage.remainingMs()) throw budgetError(label, usage);
      log(
        `llm: すべてのモデルが失敗したので、${Math.round(policy.roundGapMs / 1000)} 秒待ってもう一周します`,
      );
      const waitStart = now();
      await sleep(policy.roundGapMs);
      usage.elapsedMs += now() - waitStart;
      return client.generateJson(request);
    },
  };
}
