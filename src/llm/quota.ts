import { MAX_QUOTA_RETRY_DELAY_MS } from "./models.js";
import type { QuotaKind } from "./types.js";

// Gemini API の 429 (`RESOURCE_EXHAUSTED`) の本文の読み方。
// 公式の API エラーのページ (https://ai.google.dev/gemini-api/docs/troubleshooting、確かめた日: 2026-12-02) は、
// 429 のエラーの `details` の形を載せていない。ここでは Google の API の共通のエラーの形
// (`google.rpc.Status` の `details` に、`google.rpc.QuotaFailure` の `violations[].quotaId` と、
// `google.rpc.RetryInfo` の `retryDelay` ("28s" のような文字列) が入る) を前提にする。
// 実際の応答で確かめられていない形のときは、使い切りとして扱う (安全側。そのモデルはその実行では使わない)。

export interface QuotaClassification {
  kind: QuotaKind;
  /** 応答が示した待ち時間 (ミリ秒)。1 分あたりの上限で、読めたときだけ */
  retryDelayMs?: number;
}

interface Detail {
  "@type"?: unknown;
  violations?: unknown;
  retryDelay?: unknown;
}

/** `"28s"`・`"0.5s"` のような期間をミリ秒にする。読めなければ undefined */
export function parseRetryDelay(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value);
  if (!match) return undefined;
  return Math.ceil(Number(match[1]) * 1000);
}

/**
 * 429 の本文から、1 日の枠の使い切りか、1 分あたりなどの上限かを見分ける。
 * - `quotaId` に `PerDay` / `Daily` を含むものが 1 つでもあれば、使い切り。
 * - `quotaId` がすべて `PerMinute` / `PerSecond` を含むなら、1 分あたりの上限 (`retryDelay` があればその分だけ待つ)。
 * - それ以外 (本文が読めない・`quotaId` がない・知らない名前) は、使い切り。
 */
export function classifyQuota429(body: string): QuotaClassification {
  let details: Detail[] = [];
  try {
    const parsed = JSON.parse(body) as { error?: { details?: unknown } };
    if (Array.isArray(parsed.error?.details)) details = parsed.error.details as Detail[];
  } catch {
    return { kind: "exhausted" };
  }
  const quotaIds: string[] = [];
  let retryDelayMs: number | undefined;
  for (const detail of details) {
    if (detail === null || typeof detail !== "object") continue;
    if (Array.isArray(detail.violations)) {
      for (const violation of detail.violations as { quotaId?: unknown }[]) {
        if (typeof violation?.quotaId === "string") quotaIds.push(violation.quotaId);
      }
    }
    const delay = parseRetryDelay(detail.retryDelay);
    if (delay !== undefined) retryDelayMs = delay;
  }
  if (quotaIds.length === 0 || quotaIds.some((id) => /PerDay|Daily/i.test(id))) {
    return { kind: "exhausted" };
  }
  if (quotaIds.every((id) => /PerMinute|PerSecond/i.test(id))) {
    return { kind: "rate", ...(retryDelayMs !== undefined ? { retryDelayMs } : {}) };
  }
  return { kind: "exhausted" };
}

/** 待ち時間が長すぎるときは、待たない */
export function isWorthWaiting(delayMs: number): boolean {
  return delayMs <= MAX_QUOTA_RETRY_DELAY_MS;
}
