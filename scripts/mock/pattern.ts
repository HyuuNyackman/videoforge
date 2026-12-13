// 見た目のパターンの約束。`patterns/<番号>-<名前>.tsx` は、この形の `pattern` を export する。
import type { ComponentType } from "react";
import type { HookContent } from "./content.js";

/** パターンが同梱するフォント。`url` は、フォントのファイルを import した値 */
export interface MockFont {
  family: string;
  url: string;
  /** 可変フォントなら `"100 900"` のように幅で書く。既定は `"400"` */
  weight?: string;
}

export interface MockPattern {
  /** ファイル名と同じ (`02-terminal`) */
  id: string;
  /** 日本語の名前 (`ターミナル / ブラウン管`) */
  name: string;
  /** 描く前に読み込むフォント。Noto Sans JP は、いつも読み込む */
  fonts?: readonly MockFont[];
  /** 静止画にするフレーム。既定は 45 (1.5 秒。入りの動きが終わったところ) */
  frame?: number;
  /** 1920×1080 の場面。背景から字幕・進み具合まで、全部をこの部品が描く */
  Scene: ComponentType<{ content: HookContent }>;
}

/** 静止画にする既定のフレーム */
export const DEFAULT_STILL_FRAME = 45;

/** パターンの Composition の id (パターンによらず同じ) */
export const PATTERN_COMPOSITION_ID = "pattern";
