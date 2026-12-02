// 見た目のパターンを比べるための、全パターンで同じ場面の内容 (横の本編の冒頭)。
// 題材は架空の CLI「Kumo」。パターンのファイルは、文字をここから読み、自分で書かない。
import type { IconName } from "./icons.js";

export interface HookContent {
  /** 題材の名前 */
  tool: string;
  /** 題の上の小さな英字のラベル */
  kicker: string;
  /** 上の帯の見出し (章の名前) */
  section: string;
  /** 題材の種類のタグと、そのアイコン */
  tag: string;
  tagIcon: IconName;
  /** 主のアイコン (場面の中心) */
  icon: IconName;
  /** 大きな題。2 行。2 行目を強調する */
  titleLines: readonly [string, string];
  /** 字幕。`[[...]]` が強調の語、`\n` が改行 */
  subtitle: string;
  /** 章の番号 (1 から) と章の数 */
  chapter: number;
  chapters: number;
  /** 今の章の中の進み具合 (0〜1) */
  chapterProgress: number;
}

export const HOOK: HookContent = {
  tool: "Kumo",
  kicker: "Today's tool — Kumo",
  section: "今日の題材",
  tag: "架空の CLI",
  tagIcon: "box",
  icon: "shieldAlert",
  titleLines: ["設定ミスを", "実行前に止める"],
  subtitle: "設定ファイルの[[間違い]]を、\n実行する前に見つけてくれる道具です。",
  chapter: 1,
  chapters: 6,
  chapterProgress: 0.15,
};

/** 字幕の切れ端。`em` は強調の語、`br` は改行 */
export type SubtitlePiece =
  { kind: "text"; text: string } | { kind: "em"; text: string } | { kind: "br" };

/** 字幕の文を、強調の語 (`[[...]]`) と改行 (`\n`) で切る */
export function splitSubtitle(text: string): SubtitlePiece[] {
  const pieces: SubtitlePiece[] = [];
  for (const part of text.split(/(\[\[.+?\]\])/)) {
    if (part === "") continue;
    if (part.startsWith("[[") && part.endsWith("]]")) {
      pieces.push({ kind: "em", text: part.slice(2, -2) });
      continue;
    }
    part.split("\n").forEach((row, i) => {
      if (i > 0) pieces.push({ kind: "br" });
      if (row !== "") pieces.push({ kind: "text", text: row });
    });
  }
  return pieces;
}

/** `01/06` の形の章の番号 */
export function chapterLabel(chapter: number, chapters: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(chapter)}/${pad(chapters)}`;
}

/**
 * 場面に出るすべての文字 (重複なし)。フォントを場面の文字だけに絞って入手するときに使う。
 * 英数字と記号 (ASCII の印字できる文字) は、ラベルや飾りの文字のために全部入れる。
 */
export function sceneCharacters(content: HookContent = HOOK, extra = ""): string {
  const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
  const texts = [
    content.tool,
    content.kicker,
    content.section,
    content.tag,
    ...content.titleLines,
    content.subtitle.replace(/\[\[|\]\]|\n/g, ""),
    extra,
    ascii,
  ];
  return [...new Set(Array.from(texts.join("")))].sort().join("");
}
