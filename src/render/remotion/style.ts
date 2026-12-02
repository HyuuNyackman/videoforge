import type { CSSProperties } from "react";
import type { Theme } from "../theme.js";

import type { Layout } from "../layout.js";

export { SIZES } from "../layout.js";
export type { Layout };

/**
 * 描画のすべての文字 (字幕・題・サムネイル・コード) に使うフォント。
 * `assets/fonts/` に同梱した Noto Sans JP (SIL OFL) を `font.ts` で読み込む。
 * 環境のフォントには頼らない。最後の `sans-serif` は、読み込みに失敗したときの保険。
 */
export const FONT_NAME = "Noto Sans JP";
export const FONT_FAMILY = `"${FONT_NAME}", sans-serif`;
/**
 * コードは、同梱した JetBrains Mono (SIL OFL) で描く。日本語の文字 (コメントなど) は、
 * 続く Noto Sans JP で描かれる。
 */
export const MONO_NAME = "JetBrains Mono";
export const MONO_FAMILY = `"${MONO_NAME}", "${FONT_NAME}", monospace`;

export function background(theme: Theme): CSSProperties {
  return {
    background: `linear-gradient(135deg, ${theme.backgroundFrom}, ${theme.backgroundTo})`,
    color: theme.text,
    fontFamily: FONT_FAMILY,
  };
}
