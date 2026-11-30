import type { HistoryEntry, StarsSnapshot, StateData, VideoIds } from "./schema.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC の日付 (`YYYY-MM-DD`)。 */
export function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `today` から `days` 日より古い日付を返す境目 (この日付より前は古い)。 */
function cutoff(today: string, days: number): string {
  return toDateString(new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS));
}

/** `today` から `days` 日より古いスナップショットを取り除く。取り除いた数を返す。 */
export function pruneSnapshots(data: StateData, today: string, days: number): number {
  const limit = cutoff(today, days);
  const before = data.snapshots.length;
  data.snapshots = data.snapshots.filter((s) => s.date >= limit);
  return before - data.snapshots.length;
}

/** 同じ日付のスナップショットは置き換える。 */
export function setSnapshot(data: StateData, snapshot: StarsSnapshot): void {
  data.snapshots = [...data.snapshots.filter((s) => s.date !== snapshot.date), snapshot].sort(
    (a, b) => a.date.localeCompare(b.date),
  );
}

/** 題材を選んだ記録 (`selected`)。同じ `key` と `runId` があれば置き換える。 */
export function recordSelected(
  data: StateData,
  entry: { key: string; runId: string; date: string },
): void {
  upsert(data, { ...entry, status: "selected" });
}

/**
 * 題材を投稿した記録 (`published`)。同じ `key` と `runId` の `selected` を
 * `published` に進める。なければ新しく足す。
 */
export function recordPublished(
  data: StateData,
  entry: { key: string; runId: string; date: string; videoIds?: VideoIds },
): void {
  upsert(data, { ...entry, status: "published" });
}

function upsert(data: StateData, entry: HistoryEntry): void {
  const index = data.history.findIndex((e) => e.key === entry.key && e.runId === entry.runId);
  if (index === -1) {
    data.history.push(entry);
    return;
  }
  const previous = data.history[index];
  // 投稿の記録を、遅れて届いた `selected` で戻さない
  if (previous?.status === "published" && entry.status === "selected") return;
  data.history[index] = entry;
}

/**
 * 今日は選ばない題材のキー。`published` は `publishedDays` 日、`selected` は
 * `selectedDays` 日のあいだ外す。
 */
export function excludedKeys(
  history: readonly HistoryEntry[],
  today: string,
  days: { publishedDays: number; selectedDays: number },
): Set<string> {
  const publishedLimit = cutoff(today, days.publishedDays);
  const selectedLimit = cutoff(today, days.selectedDays);
  const keys = new Set<string>();
  for (const entry of history) {
    const limit = entry.status === "published" ? publishedLimit : selectedLimit;
    if (entry.date >= limit) keys.add(entry.key);
  }
  return keys;
}
