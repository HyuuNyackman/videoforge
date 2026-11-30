/** 中央値。空のときは `NaN`。 */
export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** RTF = 合成にかかった秒数 ÷ できた音声の秒数。小さいほど速い。 */
export function rtf(synthSeconds: number, audioSeconds: number): number {
  return audioSeconds > 0 ? synthSeconds / audioSeconds : Number.NaN;
}
