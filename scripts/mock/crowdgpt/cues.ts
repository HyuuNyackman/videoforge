// 語りの文の時刻から、場面の区切りを出す。数字は音声の長さから決まるので、ここでは文の番号で呼ぶ。
import { interpolate } from "remotion";
import type { NarrationTiming } from "./audio.js";
import { easeInOut } from "./math.js";
import { SCENE_OF_LINE } from "./narration.js";

export interface Cues {
  /** 場面 1〜6 の始まりと終わり (フレーム) */
  s: readonly number[];
  e: readonly number[];
  /** 語りの各文 (場面とは別。字幕の切り替えに使う) の始まりと終わり */
  lineS: readonly number[];
  lineE: readonly number[];
  total: number;
}

export function cuesFrom(timing: NarrationTiming): Cues {
  if (
    timing.starts.length !== SCENE_OF_LINE.length ||
    timing.ends.length !== SCENE_OF_LINE.length
  ) {
    throw new Error(`語りは ${SCENE_OF_LINE.length} 文である必要があります`);
  }
  const s: number[] = [];
  const e: number[] = [];
  SCENE_OF_LINE.forEach((scene, i) => {
    const start = timing.starts[i] ?? 0;
    const end = timing.ends[i] ?? start;
    if (s[scene - 1] === undefined) s[scene - 1] = start;
    e[scene - 1] = end;
  });
  return { s, e, lineS: timing.starts, lineE: timing.ends, total: timing.totalFrames };
}

/** 文 `n` (1 から) の中の位置 `f` (0〜1) のフレーム */
export function at(cues: Cues, n: number, f: number): number {
  const s = cues.s[n - 1] ?? 0;
  const e = cues.e[n - 1] ?? s;
  return s + (e - s) * f;
}

/**
 * カメラの寄り・引き。図の領域だけに掛ける (字幕・見出しは動かさない)。
 * 文 1〜2 はゆっくり寄り、文 4 の比べる場面でサーバーと皿に寄り、文 5 は動かさず (数字だけを動かす)、文 6 で引く。
 */
export function cameraAt(frame: number, cues: Cues): { scale: number; tx: number; ty: number } {
  const keys: { f: number; scale: number; tx: number; ty: number }[] = [
    { f: 0, scale: 1.0, tx: 0, ty: 0 },
    { f: at(cues, 2, 1), scale: 1.07, tx: 0, ty: 0 },
    { f: at(cues, 3, 0.1), scale: 1.0, tx: 0, ty: 0 },
    { f: at(cues, 4, 0.22), scale: 1.0, tx: 0, ty: 0 },
    { f: at(cues, 4, 0.4), scale: 1.04, tx: -40, ty: 0 },
    { f: at(cues, 4, 0.88), scale: 1.04, tx: -40, ty: 0 },
    { f: cues.s[4] ?? 0, scale: 1.0, tx: 0, ty: 0 },
    { f: at(cues, 6, 0) - 16, scale: 1.0, tx: 0, ty: 0 },
    { f: at(cues, 6, 0) - 15, scale: 1.22, tx: 0, ty: 0 },
    { f: at(cues, 6, 1), scale: 1.0, tx: 0, ty: 0 },
    { f: cues.total, scale: 1.0, tx: 0, ty: 0 },
  ];
  const frames = keys.map((k) => k.f);
  const opts = { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: easeInOut } as const;
  return {
    scale: interpolate(
      frame,
      frames,
      keys.map((k) => k.scale),
      opts,
    ),
    tx: interpolate(
      frame,
      frames,
      keys.map((k) => k.tx),
      opts,
    ),
    ty: interpolate(
      frame,
      frames,
      keys.map((k) => k.ty),
      opts,
    ),
  };
}
