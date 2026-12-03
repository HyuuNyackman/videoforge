// 動画の箇条書きの場面の文字。冒頭の場面は HOOK (content.ts) を使う。
// 題材は、冒頭と同じ架空の CLI「Kumo」。
import type { IconName } from "./icons.js";

export interface BulletItem {
  icon: IconName;
  text: string;
}

export interface BulletsContent {
  /** 上の帯の見出しと、章の番号 (1 から) と章の数 */
  section: string;
  chapter: number;
  chapters: number;
  chapterProgress: number;
  /** 大きな題。2 行。2 行目を強調する */
  titleLines: readonly [string, string];
  /** 箇条書きの 3 項目 */
  items: readonly [BulletItem, BulletItem, BulletItem];
  /** 字幕。`[[...]]` が強調の語、`\n` が改行 */
  subtitle: string;
}

export const BULLETS: BulletsContent = {
  section: "しくみ",
  chapter: 2,
  chapters: 6,
  chapterProgress: 0.3,
  titleLines: ["Kumo の", "決まり"],
  items: [
    { icon: "box", text: "規則を定義ファイルから読む" },
    { icon: "cpu", text: "設定ファイルと照らし合わせる" },
    { icon: "triangleAlert", text: "間違いを場所つきで知らせる" },
  ],
  subtitle: "規則は、設定の隣に置いた小さな[[定義ファイル]]に書くだけです。",
};
