// 動画の約束。`videos/<番号>-<名前>.tsx` は、この形の `video` を export する。
// 冒頭の場面は、パターンの Scene (静止画と同じもの) をそのまま使う。
import type { ComponentType } from "react";
import type { BulletsContent } from "./video-content.js";

/** 動画の Composition の id */
export const VIDEO_COMPOSITION_ID = "pattern-video";

export interface MockVideo {
  /** 箇条書きの場面。`content` を読み、場面の中のフレームで動く */
  Bullets: ComponentType<{ content: BulletsContent }>;
  /** 切り替えの覆い。`cover` は 0 (見えない) 〜 1 (一番濃い) */
  Cover: ComponentType<{ cover: number }>;
}
