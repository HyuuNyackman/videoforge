import type { CSSProperties } from "react";
import type { Theme } from "../theme.js";

export type Layout = "landscape" | "portrait";

/**
 * 日本語が出るフォント。ブラウザに入っているものを順に探す
 * (外のフォントは取りに行かない)。
 */
export const FONT_FAMILY =
  '"Noto Sans CJK JP", "Noto Sans JP", "IPAexGothic", "IPAGothic", "Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif';
export const MONO_FAMILY = '"Noto Sans Mono CJK JP", "DejaVu Sans Mono", "Menlo", monospace';

/** 横と縦で変える寸法 */
export const SIZES = {
  landscape: { pad: 100, heading: 56, body: 48, small: 34, subtitle: 54, subtitleBottom: 90 },
  portrait: { pad: 70, heading: 60, body: 46, small: 34, subtitle: 58, subtitleBottom: 300 },
} as const;

export function background(theme: Theme): CSSProperties {
  return {
    background: `linear-gradient(135deg, ${theme.backgroundFrom}, ${theme.backgroundTo})`,
    color: theme.text,
    fontFamily: FONT_FAMILY,
  };
}
