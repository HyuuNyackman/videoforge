// 線に沿って流れる光の粒 (尾を引く)。SVG の中に置く。
import type { ReactNode } from "react";
import { useCurrentFrame } from "remotion";
import { lerpPt } from "./math.js";
import type { Pt } from "./theme.js";

const TAIL = 7;

export interface FlowProps {
  from: Pt;
  to: Pt;
  color: string;
  /** 最初の粒が出るフレーム */
  start: number;
  /** 1 粒が端から端まで行くフレーム数 */
  travel: number;
  /** 粒の数と、粒のあいだのフレーム数 */
  count: number;
  gap: number;
  size: number;
  /** 0 以外なら、この周期 (フレーム) で繰り返し流れ続ける */
  period?: number;
  /** 線を曲げる量 (px。正で左へ) */
  bend?: number;
  /** 全体の濃さ (0〜1) */
  opacity?: number;
}

/** 線の上の位置 (t は 0〜1)。`bend` があれば、中ほどが横にふくらむ */
export function pointOn(from: Pt, to: Pt, t: number, bend = 0): Pt {
  const p = lerpPt(from, to, t);
  if (bend === 0) return p;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.sin(Math.PI * t) * bend;
  return { x: p.x + (-dy / len) * k, y: p.y + (dx / len) * k };
}

export function Flow({
  from,
  to,
  color,
  start,
  travel,
  count,
  gap,
  size,
  period = 0,
  bend = 0,
  opacity = 1,
}: FlowProps) {
  const frame = useCurrentFrame();
  const dots: ReactNode[] = [];
  for (let n = 0; n < count; n++) {
    let local = frame - start - n * gap;
    if (local < 0) continue;
    if (period > 0) local %= period;
    const p = local / travel;
    if (p > 1) continue;
    // 端で小さく現れ、小さく消える
    const edge = Math.min(1, p / 0.08, (1 - p) / 0.08);
    for (let k = 0; k < TAIL; k++) {
      const pk = p - k * 0.024;
      if (pk < 0) break;
      const pt = pointOn(from, to, pk, bend);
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
    const head = pointOn(from, to, p, bend);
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
