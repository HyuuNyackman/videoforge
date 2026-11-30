const DAY_MS = 24 * 60 * 60 * 1000;

/** 2 つの `YYYY-MM-DD` の間の日数。 */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * 星の増え (1 日あたり)。
 * 前の記録があれば、その差を記録からの日数で割る (前日なら差そのもの)。
 * なければ「星 ÷ 作られてからの日数」で近似する (最小 1 日)。
 */
export function starsGain(input: {
  stars: number;
  previous?: { stars: number; date: string } | undefined;
  today: string;
  createdAt?: string | undefined;
}): number {
  const { stars, previous, today, createdAt } = input;
  if (previous) {
    const days = Math.max(1, daysBetween(previous.date, today));
    return Math.max(0, Math.round((stars - previous.stars) / days));
  }
  const createdMs = createdAt ? Date.parse(createdAt) : NaN;
  const age = Number.isNaN(createdMs)
    ? 1
    : Math.max(1, (Date.parse(`${today}T00:00:00Z`) - createdMs) / DAY_MS);
  return Math.round(stars / Math.max(1, Math.ceil(age)));
}
