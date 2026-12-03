import type { QuotaKind } from "./types.js";

// Gemini API の 429 (`RESOURCE_EXHAUSTED`) の本文の読み方。
// 公式の API エラーのページ (https://ai.google.dev/gemini-api/docs/troubleshooting、確かめた日: 2026-12-02) は、
// 429 のエラーの `details` の形を載せていない。ここでは Google の API の共通のエラーの形
// (`google.rpc.Status` の `details` に、`google.rpc.QuotaFailure` の `violations[].quotaId` と、
// `google.rpc.RetryInfo` の `retryDelay` が入る) を前提にする。待ってやり直すことはしないので、`retryDelay` は読まない。
// 実際の応答で確かめられていない形のときは、使い切りとして扱う (安全側。そのモデルはその実行では使わない)。

export interface QuotaClassification {
  kind: QuotaKind;
}

interface Detail {
  "@type"?: unknown;
  violations?: unknown;
}

/**
 * 429 の本文から、1 日の枠の使い切りか、1 分あたりなどの上限かを見分ける。
 * - `quotaId` に `PerDay` / `Daily` を含むものが 1 つでもあれば、使い切り。
 * - `quotaId` がすべて `PerMinute` / `PerSecond` を含むなら、1 分あたりの上限。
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
  for (const detail of details) {
    if (detail === null || typeof detail !== "object") continue;
    if (Array.isArray(detail.violations)) {
      for (const violation of detail.violations as { quotaId?: unknown }[]) {
        if (typeof violation?.quotaId === "string") quotaIds.push(violation.quotaId);
      }
    }
  }
  if (quotaIds.length === 0 || quotaIds.some((id) => /PerDay|Daily/i.test(id))) {
    return { kind: "exhausted" };
  }
  if (quotaIds.every((id) => /PerMinute|PerSecond/i.test(id))) {
    return { kind: "rate" };
  }
  return { kind: "exhausted" };
}
