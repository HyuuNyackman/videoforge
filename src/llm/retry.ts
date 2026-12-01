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

  constructor(readonly maxCalls: number) {}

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

/**
 * クライアントを包み、一時的な失敗 (503・429・タイムアウト・接続の失敗) のときだけ、
 * 同じモデルで間を空けてやり直す。直らない失敗 (400 など) はやり直さず、すぐ投げる。
 * スキーマが API に断られたとき (`schemaRejected`) は、待たずに、同じモデルへ JSON モードで 1 回だけ送り直す。
 * これはやり直しの回数 (`waitsMs`) に数えない。同じスキーマ名は、次からは最初から JSON モードで送る。
 * 呼ぶ回数は `usage` の上限まで (JSON モードへの送り直しも 1 回に数える)。上限を超えるときは投げて、呼ぶ側が次のモデルへ回る。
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
      const startedAt = now();
      let current: LlmRequest = jsonOnly.has(request.schemaName)
        ? { ...request, responseMode: "json" }
        : request;
      for (let attempt = 0; ; attempt++) {
        if (!usage.reserve()) {
          throw new LlmError(
            `${label}: 1 回の実行で LLM を呼ぶ回数の上限 (${usage.maxCalls}) に達しました`,
          );
        }
        try {
          const text = await client.generateJson(current);
          usage.successes++;
          usage.lastModel = client.model;
          usage.lastForm = current.responseMode ?? "schema";
          return text;
        } catch (error) {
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
          const wait = policy.waitsMs[attempt];
          if (wait === undefined) {
            throw new LlmError(`${error.message} (${attempt} 回やり直しても直りませんでした)`, {
              cause: error,
              retryable: false,
              ...(error.status ? { status: error.status } : {}),
            });
          }
          if (now() - startedAt + wait > policy.maxMsPerModel) {
            throw new LlmError(
              `${error.message} (このモデルに使える時間の上限を超えるので、やり直しません)`,
              { cause: error, retryable: false, ...(error.status ? { status: error.status } : {}) },
            );
          }
          log(
            `llm: ${label} が一時的に失敗しました (${error.message})。${Math.round(wait / 1000)} 秒待って ${attempt + 1} 回目のやり直しをします`,
          );
          usage.retries++;
          await sleep(wait);
        }
      }
    },
  };
}
