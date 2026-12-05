// 場面の動きの決まり。場面の部品と、動きの時刻の計算と、検査が同じ値を使う。
// 見やすさのため、1 つの場面で同時に動かす「主役の動き」を絞り、カメラは必要なときだけ動かす。
// 数値は目安で、見本を見て詰める (確かめた日: 2026-12-05)。

import { FPS } from "./frames.js";

export const MOTION_RULES = {
  /** 1 つの場面で、同時に動く主役の動きの上限 */
  maxLeads: 2,
  /** 同時に出たい要素を、順に出すときの間隔 (秒)。0.15〜0.3 秒 */
  staggerSeconds: { min: 0.15, max: 0.3 },
  /** 主役でない要素の透明度。語りが今言っているもの以外を、少し弱める */
  dimOpacity: 0.6,
  /** 主役の動き 1 つが続く長さ (フレーム)。ばねの跳ねや輪の広がりの、目に見える部分 */
  leadFrames: 12,
  camera: {
    /** 1 つの場面でカメラを動かす回数の上限 */
    maxMovesPerScene: 1,
    /** 寄りの強さ (最後の拡大率)。画面に収まらないときだけ使う */
    scale: 1.05,
    /** 注目する点へ画面を動かす割合 */
    follow: 0.3,
  },
} as const;

/** 順に出すときの間隔 (フレーム)。決まりの範囲 (0.15〜0.3 秒) の内で、間隔が詰まりすぎない値 */
export const STAGGER_FRAMES = 6;
export const STAGGER_MIN_FRAMES = Math.ceil(MOTION_RULES.staggerSeconds.min * FPS);
export const STAGGER_MAX_FRAMES = Math.floor(MOTION_RULES.staggerSeconds.max * FPS);

/** 主役の動き 1 つ。`start` から `end` の手前まで動く (終わりは含めない) */
export interface MotionLead {
  /** 区間の先頭からのフレーム (動画全体のときは動画の先頭から) */
  start: number;
  end: number;
  /** 何の動きか (表に出す名前) */
  label: string;
}

/** 長さ `leadFrames` の主役の動きを作る */
export const lead = (start: number, label: string, frames: number = MOTION_RULES.leadFrames) =>
  ({ start, end: start + frames, label }) satisfies MotionLead;

/** 同じ時刻に動いている主役の動きの数の最大。終わりの瞬間に始まる動きは、重ならない */
export function maxConcurrentLeads(leads: readonly MotionLead[]): number {
  return concurrencyAtStarts(leads).reduce((m, c) => Math.max(m, c.count), 0);
}

export interface Concurrency {
  /** 動きが始まるフレーム */
  frame: number;
  /** そのとき動いている数 */
  count: number;
}

/** 動きが始まるフレームごとの、同時に動いている数 (最大はどれかの始まりで起きる) */
export function concurrencyAtStarts(leads: readonly MotionLead[]): Concurrency[] {
  const starts = [...new Set(leads.map((l) => l.start))].sort((a, b) => a - b);
  return starts.map((frame) => ({
    frame,
    count: leads.filter((l) => l.start <= frame && frame < l.end).length,
  }));
}

/** 動きの時刻の表 (人が読む用)。始まりの順に、始まり・終わり・名前・そのとき動く数 */
export function describeLeads(leads: readonly MotionLead[]): string {
  const sorted = [...leads].sort((a, b) => a.start - b.start || a.end - b.end);
  const count = new Map(concurrencyAtStarts(leads).map((c) => [c.frame, c.count]));
  const rows = sorted.map(
    (l) =>
      `${String(l.start).padStart(5)} - ${String(l.end).padStart(5)}  同時 ${count.get(l.start) ?? 1}  ${l.label}`,
  );
  return `${rows.join("\n")}${rows.length === 0 ? "" : "\n"}`;
}

/** 主役でないものの透明度。`focus` は 0 (主役の動きなし) 〜 1 (主役が動いている) */
export const dimmedOpacity = (focus: number): number => 1 - (1 - MOTION_RULES.dimOpacity) * focus;

/** 画面に収まらないものがあるか。収まるなら、カメラは動かさない */
export function overflowsArea(
  extents: readonly { x0: number; x1: number; y0: number; y1: number }[],
  width: number,
  height: number,
): boolean {
  return extents.some((e) => e.x0 < 0 || e.y0 < 0 || e.x1 > width || e.y1 > height);
}

/**
 * 画面に収まらないとき、注目する点 `focus` へ画面を動かす量 (px)。はみ出した分より多くは動かさない。
 * 拡大はしない (拡大すると、はみ出しが増える)。収まっているなら動かさない。
 */
export function cameraPan(
  extents: readonly { x0: number; x1: number; y0: number; y1: number }[],
  width: number,
  height: number,
  focus: { x: number; y: number },
): { x: number; y: number } {
  const axis = (lo: number, hi: number, size: number, want: number): number => {
    // 内容を右へ動かせる量は、左のはみ出しまで。左へは、右のはみ出しまで
    const right = Math.max(0, -lo);
    const left = Math.max(0, hi - size);
    return Math.min(right, Math.max(-left, want));
  };
  const lo = {
    x: Math.min(...extents.map((e) => e.x0)),
    y: Math.min(...extents.map((e) => e.y0)),
  };
  const hi = {
    x: Math.max(...extents.map((e) => e.x1)),
    y: Math.max(...extents.map((e) => e.y1)),
  };
  return {
    x: axis(lo.x, hi.x, width, (width / 2 - focus.x) * MOTION_RULES.camera.follow),
    y: axis(lo.y, hi.y, height, (height / 2 - focus.y) * MOTION_RULES.camera.follow),
  };
}
