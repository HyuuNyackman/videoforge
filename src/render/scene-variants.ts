import type { RenderVisual } from "./schema.js";

// 同じ型でも、題材ごとに配置や色の見せ方を変える。変え方は、場面の中身 (文字列) から決まる
// 決まった乱数 (同じ題材なら、描き直しても同じ見た目) で、描画の乱数 (フレームごとの揺れ) とは別。

/** 文字列の並びから、32 ビットの種を作る (FNV-1a) */
export function seedOf(parts: readonly string[]): number {
  let hash = 0x811c9dc5;
  for (const ch of parts.join("\u0000")) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** 種と、選ぶ項目の名前 (`salt`) から、0 以上 `count` 未満の番号を決める。項目ごとに独立に決まる */
export function pickIndex(seed: number, salt: number, count: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % count;
}

type Visual<K extends string> = Extract<RenderVisual, { component: K }>;

// 色は、動画の主色 (`scene-colors.ts`) にそろえるので、ここでは変えない。変えるのは、配置と動きの向きだけ。

export interface VersusVariant {
  /** 行の入り方。横から滑り込む (`slide`) か、下からせり上がる (`rise`) か */
  entry: "slide" | "rise";
}

export function versusVariant(visual: Visual<"versus">): VersusVariant {
  const seed = seedOf([
    visual.left.label,
    visual.right.label,
    ...visual.rows.flatMap((row) => [row.label, row.left, row.right]),
  ]);
  return { entry: pickIndex(seed, 1, 2) === 0 ? "slide" : "rise" };
}

export interface WarningVariant {
  /** 枠の飾り。斜めの縞 (`stripes`) か、四隅の括弧 (`brackets`) か。色は、警告なので常に赤 */
  frame: "stripes" | "brackets";
}

export function warningVariant(visual: Visual<"warning">): WarningVariant {
  const seed = seedOf([visual.title ?? "", ...visual.alerts.map((alert) => alert.label)]);
  return { frame: pickIndex(seed, 1, 2) === 0 ? "stripes" : "brackets" };
}

// ---- 第 2 弾の型 ----

export interface ChartVariant {
  /** 棒が伸びる向き */
  orientation: "vertical" | "horizontal";
}

export function chartVariant(visual: Visual<"chart">): ChartVariant {
  const seed = seedOf([visual.unit, ...visual.bars.map((bar) => bar.label)]);
  return { orientation: pickIndex(seed, 1, 2) === 0 ? "vertical" : "horizontal" };
}

export interface SnippetVariant {
  /** 打ち込み中のカーソル。四角 (`block`) か、縦線 (`bar`) か */
  cursor: "block" | "bar";
}

export function snippetVariant(visual: Visual<"snippet">): SnippetVariant {
  return { cursor: pickIndex(seedOf(visual.lines), 1, 2) === 0 ? "block" : "bar" };
}

export interface StackVariant {
  /** 層の入り方。上から落ちる (`drop`)、左右から滑り込む (`slide`) */
  entry: "drop" | "slide";
}

export function stackVariant(visual: Visual<"stack">): StackVariant {
  return {
    entry:
      pickIndex(seedOf(visual.layers.map((layer) => layer.label)), 1, 2) === 0 ? "drop" : "slide",
  };
}

export interface TimelineVariant {
  /** 名前を、線の右に並べる (`right`) か、左右交互に置く (`alternate`) か */
  side: "right" | "alternate";
}

export function timelineVariant(visual: Visual<"timeline">): TimelineVariant {
  const seed = seedOf(visual.points.map((point) => point.label));
  return { side: pickIndex(seed, 1, 2) === 0 ? "right" : "alternate" };
}

export interface BeforeAfterVariant {
  /** 切り替えの向き。上から下 (`down`)、左から右 (`across`) */
  wipe: "down" | "across";
}

export function beforeAfterVariant(visual: Visual<"beforeafter">): BeforeAfterVariant {
  const seed = seedOf(visual.rows.flatMap((row) => [row.label, row.before, row.after]));
  return { wipe: pickIndex(seed, 1, 2) === 0 ? "down" : "across" };
}

export interface BrowserVariant {
  /** 要素の並べ方。2 列 (`grid`) か、縦 1 列 (`list`) か */
  layout: "grid" | "list";
}

export function browserVariant(visual: Visual<"browser">): BrowserVariant {
  const seed = seedOf([visual.url, ...visual.tiles.map((tile) => tile.label)]);
  return { layout: pickIndex(seed, 1, 2) === 0 ? "grid" : "list" };
}
