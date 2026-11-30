import { createHash } from "node:crypto";

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間の日付 `YYYYMMDD`。 */
export function jstDate(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10).replaceAll("-", "");
}

/** 日本時間の日付 `YYYY-MM-DD`。通知の題名など、人が読む場所で使う。 */
export function jstDateDashed(now: Date): string {
  const d = jstDate(now);
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

/**
 * 実行の ID: `<日本時間の日付>-<題材のキーのハッシュの先頭 8 桁>`。
 * 同じ日に同じ題材でやり直すと同じ値になるので、投稿の二重の防止 (実行の ID と形式) が効く。
 */
export function buildRunId(now: Date, topicKey: string): string {
  const hash = createHash("sha256").update(topicKey).digest("hex").slice(0, 8);
  return `${jstDate(now)}-${hash}`;
}

/** 実行の ID が、その日 (`YYYYMMDD`) の実行か。題材が決まる前の仮の ID (日付だけ) も含む。 */
export function isRunOfDate(runId: string, date: string): boolean {
  return runId === date || runId.startsWith(`${date}-`);
}
