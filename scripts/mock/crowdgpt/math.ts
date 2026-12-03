import { Easing, interpolate } from "remotion";
import type { Pt } from "./theme.js";

export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

/** frame が a→b のあいだに 0→1 (外は止まる)。easing は省くと直線 */
export function prog(frame: number, a: number, b: number, easing?: (t: number) => number): number {
  return interpolate(frame, [a, b], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    ...(easing ? { easing } : {}),
  });
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpPt(a: Pt, b: Pt, t: number): Pt {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/** 0〜1 の値を、0 → 1 → 0 の山にする (中ほどが 1) */
export function hump(t: number): number {
  return Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
}

/** 光の脈打ち: 周期 `period` フレームで 0〜1 */
export function pulse(frame: number, period: number, phase = 0): number {
  return 0.5 + 0.5 * Math.sin(((frame + phase) / period) * Math.PI * 2);
}
