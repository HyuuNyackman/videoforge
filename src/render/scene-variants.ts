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

/** 比べるの色の組の数。左と右で別の色になる */
export const VERSUS_PALETTES = 3;
export interface VersusVariant {
  palette: number;
  /** 行の入り方。横から滑り込む (`slide`) か、下からせり上がる (`rise`) か */
  entry: "slide" | "rise";
}

export function versusVariant(visual: Visual<"versus">): VersusVariant {
  const seed = seedOf([
    visual.left.label,
    visual.right.label,
    ...visual.rows.flatMap((row) => [row.label, row.left, row.right]),
  ]);
  return {
    palette: pickIndex(seed, 0, VERSUS_PALETTES),
    entry: pickIndex(seed, 1, 2) === 0 ? "slide" : "rise",
  };
}

/** 手順の色の数 */
export const PROCEDURE_PALETTES = 4;
export interface ProcedureVariant {
  palette: number;
  /** 縦に並べるとき、段を左右に振る (ジグザグ) か、まっすぐ並べるか */
  zigzag: boolean;
}

export function procedureVariant(visual: Visual<"procedure">): ProcedureVariant {
  const seed = seedOf(visual.stages.map((stage) => stage.label));
  return {
    palette: pickIndex(seed, 0, PROCEDURE_PALETTES),
    zigzag: pickIndex(seed, 1, 2) === 0,
  };
}

export interface WarningVariant {
  /** 警告の色。赤 (`red`) か、橙がかった赤 (`ember`) か */
  accent: "red" | "ember";
  /** 枠の飾り。斜めの縞 (`stripes`) か、四隅の括弧 (`brackets`) か */
  frame: "stripes" | "brackets";
}

export function warningVariant(visual: Visual<"warning">): WarningVariant {
  const seed = seedOf([visual.title ?? "", ...visual.alerts.map((alert) => alert.label)]);
  return {
    accent: pickIndex(seed, 0, 2) === 0 ? "red" : "ember",
    frame: pickIndex(seed, 1, 2) === 0 ? "stripes" : "brackets",
  };
}
