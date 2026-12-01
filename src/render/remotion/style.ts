import type { CSSProperties } from "react";
import type { Theme } from "../theme.js";

export type Layout = "landscape" | "portrait";

/**
 * 描画のすべての文字 (字幕・題・サムネイル・コード) に使うフォント。
 * `assets/fonts/` に同梱した Noto Sans JP (SIL OFL) を `font.ts` で読み込む。
 * 環境のフォントには頼らない。最後の `sans-serif` は、読み込みに失敗したときの保険。
 */
export const FONT_NAME = "Noto Sans JP";
export const FONT_FAMILY = `"${FONT_NAME}", sans-serif`;
/** コードも同じフォントで描く (等幅のフォントは同梱しない) */
export const MONO_FAMILY = FONT_FAMILY;

/** 横と縦で変える寸法 */
export const SIZES = {
  landscape: {
    pad: 100,
    heading: 56,
    body: 48,
    small: 34,
    subtitle: 54,
    subtitleBottom: 90,
    subtitleWidth: 30,
  },
  portrait: {
    pad: 70,
    heading: 60,
    body: 46,
    small: 34,
    subtitle: 58,
    subtitleBottom: 300,
    subtitleWidth: 15,
  },
} as const;

export function background(theme: Theme): CSSProperties {
  return {
    background: `linear-gradient(135deg, ${theme.backgroundFrom}, ${theme.backgroundTo})`,
    color: theme.text,
    fontFamily: FONT_FAMILY,
  };
}
