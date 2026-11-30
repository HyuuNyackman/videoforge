import type { Candidate } from "../core/index.js";
import type { HistoryEntry } from "../state/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 新しさの点が半分になる日数 */
const FRESHNESS_HALF_LIFE_DAYS = 7;
/** 題材の種類の釣り合いを見る日数 */
const BALANCE_DAYS = 7;
const WEIGHTS = { growth: 0.6, freshness: 0.25, balance: 0.15 } as const;

export interface ScoredCandidate {
  candidate: Candidate;
  score: number;
}

/** リポジトリとそれ以外の 2 つに分けて、続けて同じ種類にならないようにする。 */
function groupOf(kind: string): "repo" | "other" {
  return kind === "repo" ? "repo" : "other";
}

/**
 * 点数 = 伸び (0〜1) と新しさ (0〜1) と種類の釣り合い (0〜1) の重みつき和。
 * - 伸び: `starsGain` があるものは、対数をとって最大値で割る。ないもの (記事など) は、
 *   ソースが並べた順 (先頭ほど高い) で 0〜1 にする。
 * - 新しさ: `publishedAt` からの日数で半減する。日付がなければ 0.5。
 * - 釣り合い: 直近 7 日に選んだ・投稿した題材のうち、同じ種類の割合が高いほど下げる。
 */
export function scoreCandidates(
  candidates: readonly Candidate[],
  history: readonly HistoryEntry[],
  today: string,
  now: Date,
): ScoredCandidate[] {
  const maxGain = Math.max(0, ...candidates.map((c) => c.starsGain ?? 0));
  const bySource = new Map<string, number>();
  for (const c of candidates) bySource.set(c.sourceId, (bySource.get(c.sourceId) ?? 0) + 1);
  const seen = new Map<string, number>();

  const limit = new Date(Date.parse(`${today}T00:00:00Z`) - BALANCE_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const recent = history.filter((e) => e.date >= limit);
  const recentRepo = recent.filter((e) => e.key.startsWith("github:")).length;
  const share = {
    repo: recent.length ? recentRepo / recent.length : 0,
    other: recent.length ? (recent.length - recentRepo) / recent.length : 0,
  };

  const scored = candidates.map((candidate) => {
    const index = seen.get(candidate.sourceId) ?? 0;
    seen.set(candidate.sourceId, index + 1);
    const total = bySource.get(candidate.sourceId) ?? 1;

    const growth =
      candidate.starsGain !== undefined && maxGain > 0
        ? Math.log1p(candidate.starsGain) / Math.log1p(maxGain)
        : 1 - index / total;

    let freshness = 0.5;
    if (candidate.publishedAt) {
      const ageDays = Math.max(0, (now.getTime() - Date.parse(candidate.publishedAt)) / DAY_MS);
      freshness = 0.5 ** (ageDays / FRESHNESS_HALF_LIFE_DAYS);
    }

    const balance = 1 - share[groupOf(candidate.kind)];
    const score =
      WEIGHTS.growth * growth + WEIGHTS.freshness * freshness + WEIGHTS.balance * balance;
    return { candidate, score };
  });
  // 同点は key の順で、実行のたびに同じ並びにする
  return scored.sort((a, b) => b.score - a.score || a.candidate.key.localeCompare(b.candidate.key));
}
