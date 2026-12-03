import { wrapToWidth } from "./fit.js";
import { highlightMask } from "./caption.js";

// テロップの帯の配置 (純粋な計算)。1 文ごとに字の大きさを決め、帯の高さは動画全体でそろえる。

/** 字の大きさの候補 (大きい順、px) */
export const CAPTION_SIZES = [72, 66, 60, 54, 48] as const;
export const CAPTION_LINE_HEIGHT = 1.35;
/** 帯の中の余白 (上下・左右) */
export const CAPTION_PAD_Y = 26;
export const CAPTION_PAD_X = 40;
/** 帯に使う行数の上限 */
export const CAPTION_ROWS_MAX = 3;

/** 改行で分けた行を、幅 `width` に収まるよう折った行 */
export function captionRows(caption: string, width: number, size: number): string[] {
  return caption
    .split("\n")
    .flatMap((line) => (line.trim() === "" ? [] : wrapToWidth(line.trim(), width, size)));
}

export interface CaptionFit {
  size: number;
  rows: string[];
}

/** 行数が `maxRows` 以下になる、いちばん大きい字の大きさ。どれも収まらなければ最小 */
export function fitCaption(caption: string, width: number, maxRows = CAPTION_ROWS_MAX): CaptionFit {
  for (const size of CAPTION_SIZES) {
    const rows = captionRows(caption, width, size);
    if (rows.length <= maxRows) return { size, rows };
  }
  const size = CAPTION_SIZES[CAPTION_SIZES.length - 1]!;
  return { size, rows: captionRows(caption, width, size).slice(0, maxRows) };
}

/** 帯の高さ (px)。`rows` 行を、基準の大きさで置ける高さ */
export function captionBandHeight(rows: number): number {
  return Math.ceil(rows * CAPTION_SIZES[0] * CAPTION_LINE_HEIGHT + CAPTION_PAD_Y * 2);
}

/** 動画のテロップの中で、いちばん行数が多いもの。帯の高さをそろえるために使う */
export function maxCaptionRows(captions: readonly string[], bandWidth: number): number {
  const inner = bandWidth - CAPTION_PAD_X * 2;
  return Math.max(1, ...captions.map((caption) => fitCaption(caption, inner).rows.length));
}

export interface MarkedRun {
  text: string;
  hot: boolean;
}

/**
 * 折った行ごとに、光らせる語の区間に分ける。行は元のテロップの字を順に取るので、
 * 折り返しで空白が落ちても、光らせる位置はずれない。
 */
export function markRows(
  caption: string,
  rows: readonly string[],
  highlights: readonly string[],
): MarkedRun[][] {
  const chars = [...caption];
  const mask = highlightMask(caption, highlights);
  let p = 0;
  return rows.map((row) => {
    const runs: MarkedRun[] = [];
    for (const ch of row) {
      while (p < chars.length && chars[p] !== ch) p++;
      const hot = p < chars.length && mask[p] === true;
      p++;
      const last = runs[runs.length - 1];
      if (last !== undefined && last.hot === hot) last.text += ch;
      else runs.push({ text: ch, hot });
    }
    return runs;
  });
}
