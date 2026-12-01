import { textWidth, wrapSubtitle } from "./subtitle.js";

export interface FittedTitle {
  fontSize: number;
  lines: string[];
}

export interface FitTitleOptions {
  /** 題を置ける幅 (px) */
  widthPx: number;
  /** 大きい字から順に試す字の大きさ (px) */
  fontSizes: readonly number[];
  maxLines: number;
}

/**
 * 題を、文節の区切りで折り返して `maxLines` 行に収める。
 * 大きい字から試し、収まる最初の大きさを使う。最も小さい字でも収まらなければ、
 * 最後の行の末尾を省いて `…` を付ける。
 */
export function fitTitle(text: string, options: FitTitleOptions): FittedTitle {
  const { widthPx, fontSizes, maxLines } = options;
  const sizes = [...fontSizes].sort((a, b) => b - a);
  for (const fontSize of sizes) {
    const lines = wrapSubtitle(text, widthPx / fontSize);
    if (lines.length <= maxLines) return { fontSize, lines };
  }
  const fontSize = sizes[sizes.length - 1] ?? 0;
  const maxWidth = widthPx / fontSize;
  const lines = wrapSubtitle(text, maxWidth).slice(0, maxLines);
  const last = lines[lines.length - 1] ?? "";
  const chars = [...last];
  while (chars.length > 0 && textWidth([...chars, "…"].join("")) > maxWidth) chars.pop();
  lines[lines.length - 1] = `${chars.join("")}…`;
  return { fontSize, lines };
}
