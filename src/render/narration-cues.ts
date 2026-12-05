import type { RenderVisual } from "./schema.js";

// 場面の項目 (前と後の行・メリットの項目) が出る位置を、語りの文から決める。
// 語りの文の中で、その項目の言葉が出てくる位置 (文の先頭からの割合、0〜1) を返す。
// 純粋な関数で、音声の長さが分からなくても (文字数の割合で) 決まる。

const normalize = (text: string): string => text.normalize("NFKC").toLowerCase();

/** `text` の中で、`keys` のどれかが最初に出る位置の割合 (0〜1)。どれも出なければ無し */
export function cueOf(text: string, keys: readonly string[], from = 0): number | undefined {
  const body = [...normalize(text)];
  if (body.length === 0) return undefined;
  const joined = body.join("");
  let best: number | undefined;
  for (const key of keys) {
    const k = normalize(key).trim();
    if (k === "") continue;
    const at = joined.indexOf(k, from);
    if (at >= 0 && (best === undefined || at < best)) best = at;
  }
  if (best === undefined) return undefined;
  // `indexOf` の位置は UTF-16 の単位。コードポイントの番号にそろえる
  return [...joined.slice(0, best)].length / body.length;
}

/**
 * 項目ごとの位置 (割合) を決める。`keys[i]` は、項目 i を語るときに出る言葉の候補。
 * 見つからない項目は、前後の見つかった位置のあいだに均等に置く。位置は、前の項目より前にならない。
 * `lo`・`hi` は、見つからないときに均等に置く範囲。
 */
export function narrationCues(
  text: string,
  keys: readonly (readonly string[])[],
  range: { lo: number; hi: number },
): number[] {
  const found = keys.map((k) => cueOf(text, k));
  const out: number[] = [];
  keys.forEach((_, i) => {
    const own = found[i];
    if (own !== undefined) {
      out.push(Math.max(own, out[i - 1] ?? 0));
      return;
    }
    // 前の確定した位置と、次に見つかった位置のあいだを等分する
    const prevIndex = i - 1;
    const prev = prevIndex >= 0 ? out[prevIndex]! : range.lo;
    const nextIndex = found.findIndex((f, j) => j > i && f !== undefined);
    const next = nextIndex < 0 ? range.hi : found[nextIndex]!;
    const steps = (nextIndex < 0 ? keys.length : nextIndex) - prevIndex;
    out.push(Math.max(prev, prev + (Math.max(prev, next) - prev) / Math.max(1, steps)));
  });
  return out.map((c) => Math.min(1, Math.max(0, Number(c.toFixed(4)))));
}

/** 前と後の行ごとに、後へ変わる位置を決める。後の言葉が語りに出る位置 (なければ、行の項目名の後) */
export function beforeAfterCues(
  rows: readonly { label: string; before: string; after: string }[],
  text: string,
): number[] {
  return narrationCues(
    text,
    rows.map((row) => [row.after]),
    { lo: 0.4, hi: 0.9 },
  );
}

/** メリットの項目ごとに、出る位置を決める。見出しが語りに出る位置 (なければ均等) */
export function benefitCues(
  benefits: readonly { head: string; text: string }[],
  text: string,
): number[] {
  return narrationCues(
    text,
    benefits.map((b) => [b.head]),
    { lo: 0.05, hi: 0.85 },
  );
}

/** 場面が持つ位置 (`cues`) を、語りの文から決めて付ける。位置を持たない場面は、そのまま返す */
export function withCues(visual: RenderVisual | undefined, text: string): RenderVisual | undefined {
  if (visual?.component === "beforeafter") {
    return { ...visual, cues: beforeAfterCues(visual.rows, text) };
  }
  if (visual?.component === "benefits") {
    return { ...visual, cues: benefitCues(visual.benefits, text) };
  }
  return visual;
}

/** 場面がまたがる文の 1 つ。`chars` は語りの字数、時刻は動画の先頭から (ミリ秒) */
export interface CueLine {
  chars: number;
  startMs: number;
  durationMs: number;
}

/**
 * 複数の文にまたがる場面の位置を直す。`cues` は、またがる文の語りを続けて 1 つの文とみなしたときの位置 (字数の割合) で、
 * これを、区間 (`segmentStartMs` から `segmentDurationMs`) の中の時刻の割合にする。
 * 文の間の空きや、文ごとの話す速さの違いを入れて、項目が出る時刻を、その項目を語る時刻に合わせるため。
 */
export function cuesToTime(
  cues: readonly number[],
  lines: readonly CueLine[],
  segmentStartMs: number,
  segmentDurationMs: number,
): number[] {
  const total = lines.reduce((sum, line) => sum + line.chars, 0);
  if (total === 0 || segmentDurationMs <= 0) return [...cues];
  return cues.map((cue) => {
    let rest = Math.min(1, Math.max(0, cue)) * total;
    for (const line of lines) {
      if (rest <= line.chars || line === lines[lines.length - 1]) {
        const within = line.chars === 0 ? 0 : Math.min(1, rest / line.chars);
        const ms = line.startMs + within * line.durationMs;
        return Number(
          Math.min(1, Math.max(0, (ms - segmentStartMs) / segmentDurationMs)).toFixed(4),
        );
      }
      rest -= line.chars;
    }
    return cue;
  });
}
