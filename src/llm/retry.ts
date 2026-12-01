import { DEFAULT_MAX_TOTAL_MS } from "./models.js";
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

  constructor(
    readonly maxCalls: number,
    /** 選定と台本を合わせて LLM に使える時間の上限 (ミリ秒) */
    readonly maxTotalMs: number = DEFAULT_MAX_TOTAL_MS,
  ) {}

  /** 残りの時間 (ミリ秒)。0 以下なら使い切った */
  remainingMs(): number {
    return this.maxTotalMs - this.elapsedMs;
  }

  /** 呼ぶ前に 1 回分を数える。上限を超えるなら false */
  reserve(): boolean {
    if (this.calls >= this.maxCalls) return false;
    this.calls++;
    return true;
  }

  /** 今の値。段階の前後で引いて、その段階の分を出す */
  snapshot(): { calls: number; retries: number; successes: number; jsonModeFallbacks: number } {
    return {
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
      calls: number;
      retries: number;
    }
  | undefined {
  if (!usage || !before) return undefined;
  const calls = usage.calls - before.calls;
  if (calls === 0) return undefined;
  const succeeded = usage.successes > before.successes;
  const model = succeeded ? usage.lastModel : undefined;
  const fallbacks = usage.jsonModeFallbacks - before.jsonModeFallbacks;
  return {
    ...(model ? { model } : {}),
    ...(succeeded && usage.lastForm ? { schemaForm: usage.lastForm } : {}),
    ...(fallbacks > 0 ? { jsonModeFallbacks: fallbacks } : {}),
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

/** 時間の上限に達したことを表す、やり直せない失敗 */
function budgetError(label: string, usage: LlmUsage): LlmError {
  return new LlmError(
    `${label}: LLM に使える時間の合計の上限 (${Math.round(usage.maxTotalMs / 1000)} 秒) に達したので止めます`,
  );
}

/**
 * クライアントを包み、一時的な失敗 (503・429・タイムアウト・接続の失敗) のとき、
 * 同じモデルで `retryWaitMs` だけ待って 1 回だけやり直す。それでもだめなら投げて、呼ぶ側が次のモデルへ回る。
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
      let current: LlmRequest = jsonOnly.has(request.schemaName)
        ? { ...request, responseMode: "json" }
        : request;
      for (let attempt = 0; ; attempt++) {
        if (usage.remainingMs() <= 0) throw budgetError(label, usage);
        if (!usage.reserve()) {
          throw new LlmError(
            `${label}: 1 回の実行で LLM を呼ぶ回数の上限 (${usage.maxCalls}) に達しました`,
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
          if (!(error instanceof LlmError) || !error.retryable) throw error;
          const status = error.status ? { status: error.status } : {};
          if (attempt >= 1) {
            throw new LlmError(`${error.message} (1 回やり直しても直りませんでした)`, {
              cause: error,
              retryable: false,
              ...status,
            });
          }
          if (policy.retryWaitMs >= usage.remainingMs()) {
            throw new LlmError(
              `${error.message} (LLM に使える時間の合計の上限を超えるので、やり直しません)`,
              { cause: error, retryable: false, ...status },
            );
          }
          log(
            `llm: ${label} が一時的に失敗しました (${error.message})。${Math.round(policy.retryWaitMs / 1000)} 秒待ってやり直します`,
          );
          usage.retries++;
          const waitStart = now();
          await sleep(policy.retryWaitMs);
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
