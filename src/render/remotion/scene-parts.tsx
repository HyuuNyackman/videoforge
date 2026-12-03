import { Easing, interpolate } from "remotion";
import type { ReactNode } from "react";
import { opticalShiftEm } from "../optical.js";
import type { Pt } from "../scene-layout.js";
import { alpha, textGlow } from "./neon.js";
import { MONO_FAMILY } from "./style.js";

/** frame が a→b のあいだに 0→1 (外は止まる) */
export function prog(frame: number, a: number, b: number, easing?: (t: number) => number): number {
  if (b <= a) return frame >= b ? 1 : 0;
  return interpolate(frame, [a, b], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    ...(easing ? { easing } : {}),
  });
}

export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
});

/** 0〜1 の値を、0 → 1 → 0 の山にする */
export const hump = (t: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

/** 光の脈打ち: 周期 `period` フレームで 0〜1 */
export const pulse = (frame: number, period: number, phase = 0): number =>
  0.5 + 0.5 * Math.sin(((frame + phase) / period) * Math.PI * 2);

/** 線の上の位置 (t は 0〜1)。`bend` があれば、中ほどが横にふくらむ (px。正で左) */
export function pointOn(from: Pt, to: Pt, t: number, bend = 0): Pt {
  const p = lerpPt(from, to, t);
  if (bend === 0) return p;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.sin(Math.PI * t) * bend;
  return { x: p.x + (-dy / len) * k, y: p.y + (dx / len) * k };
}

/**
 * 文字を、枠の中で上下の中央にそろえて出す。行の高さを字の大きさに対して一定にし、
 * 字面が下に寄るぶんを `opticalShiftEm` で戻す。親は `display: flex; align-items: center` にする。
 */
export function CenterText({
  text,
  size,
  color,
  weight = 700,
  glow,
  mono = false,
  spacing,
  style,
}: {
  text: string;
  size: number;
  color: string;
  weight?: number;
  glow?: number;
  mono?: boolean;
  spacing?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        fontSize: size,
        lineHeight: 1.2,
        fontWeight: weight,
        color,
        whiteSpace: "pre",
        textAlign: "center",
        transform: `translateY(${opticalShiftEm(text)}em)`,
        ...(mono ? { fontFamily: MONO_FAMILY } : {}),
        ...(spacing === undefined ? {} : { letterSpacing: spacing }),
        ...(glow === undefined ? {} : { textShadow: textGlow(color, glow) }),
        ...style,
      }}
    >
      {text}
    </div>
  );
}

/** 文字のチップ (角の丸い枠)。中の文字は上下の中央 */
export function Chip({
  text,
  width,
  height,
  size,
  color,
  opacity = 1,
}: {
  text: string;
  width: number;
  height: number;
  size: number;
  color: string;
  opacity?: number;
}) {
  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        border: `2px solid ${color}`,
        borderRadius: height / 2,
        background: alpha(color, 0.08),
        boxShadow: `0 0 22px ${alpha(color, 0.4)}`,
        opacity,
      }}
    >
      <CenterText text={text} size={size} color={color} mono glow={0.5} weight={600} />
    </div>
  );
}

export interface FlowProps {
  from: Pt;
  to: Pt;
  color: string;
  /** 最初の粒が出るフレーム (場面の先頭から) */
  start: number;
  /** 1 粒が端から端まで行くフレーム数 */
  travel: number;
  count: number;
  gap: number;
  size: number;
  bend?: number;
  /** 弾かれる流れ: 粒は `reach` まで進んで跳ね返る */
  bounce?: { reach: number; at: number };
  opacity?: number;
}

const TAIL = 6;

/** 線に沿って流れる光の粒 (尾を引く)。SVG の中に置く */
export function Flow({
  frame,
  from,
  to,
  color,
  start,
  travel,
  count,
  gap,
  size,
  bend = 0,
  bounce,
  opacity = 1,
}: FlowProps & { frame: number }): ReactNode {
  const dots: ReactNode[] = [];
  const at = (p: number): number => {
    if (bounce === undefined) return p;
    return p < bounce.at
      ? (p / bounce.at) * bounce.reach
      : bounce.reach * (1 - (p - bounce.at) / (1 - bounce.at));
  };
  for (let n = 0; n < count; n++) {
    const local = frame - start - n * gap;
    if (local < 0) continue;
    const p = local / travel;
    if (p > 1) continue;
    const edge = Math.min(1, p / 0.08, (1 - p) / 0.08);
    for (let k = 0; k < TAIL; k++) {
      const pk = p - k * 0.03;
      if (pk < 0) break;
      const pt = pointOn(from, to, at(pk), bend);
      const fade = 1 - k / TAIL;
      dots.push(
        <circle
          key={`${n}-${k}`}
          cx={pt.x}
          cy={pt.y}
          r={size * (0.35 + 0.65 * fade)}
          fill={color}
          opacity={fade * 0.9 * edge * opacity}
        />,
      );
    }
    const head = pointOn(from, to, at(p), bend);
    dots.push(
      <circle
        key={`${n}-g`}
        cx={head.x}
        cy={head.y}
        r={size * 3}
        fill={color}
        opacity={0.22 * edge * opacity}
      />,
    );
  }
  return <g>{dots}</g>;
}

/** やわらかい光 (ブルーム)。中心 `at` から外へ向かって薄くなる丸い光。親は `position: relative` にする */
export function Bloom({
  at,
  radius,
  color,
  strength = 0.4,
}: {
  at: Pt;
  radius: number;
  color: string;
  strength?: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: at.x - radius,
        top: at.y - radius,
        width: radius * 2,
        height: radius * 2,
        borderRadius: radius,
        background: `radial-gradient(circle, ${alpha(color, Math.min(1, strength))} 0%, transparent 70%)`,
        pointerEvents: "none",
      }}
    />
  );
}
