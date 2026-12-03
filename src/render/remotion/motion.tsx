import type { ReactNode } from "react";
import { random, useCurrentFrame } from "remotion";
import type { Rect } from "../layout.js";
import type { RenderVisual } from "../schema.js";
import { C, alpha } from "./neon.js";
import { easeOut, prog } from "./scene-parts.js";

// 場面の画面の動き。切り替えの走査線と、ゆっくりした寄り。数字の場面は、画面を動かさない。

/** 切り替えの走査線が、上から下へ図を現していくフレーム数 */
export const WIPE_FRAMES = 12;
/** 寄りの強さ (最後の拡大率)。つかみ・つながり・締めだけ */
export const PUSH_SCALE = 1.05;

/** 切り替えと寄りを付ける場面か。数字・仕組み (自分でカメラを持つ)・場面でない部品は付けない */
export function pushesIn(visual: RenderVisual | undefined): boolean {
  return (
    visual?.component === "hook" || visual?.component === "network" || visual?.component === "outro"
  );
}

/** 走査線で現れる場面か。前の文の続きの仕組みは、図を残すので描き直さない */
export function wipesIn(visual: RenderVisual | undefined): boolean {
  if (visual === undefined) return false;
  if (visual.component === "mechanism") return visual.continued !== true;
  return (
    visual.component === "hook" || visual.component === "network" || visual.component === "outro"
  );
}

export function SceneMotion({
  visual,
  frames,
  area,
  children,
}: {
  visual: RenderVisual | undefined;
  /** 区間の長さ (フレーム) */
  frames: number;
  area: Rect;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  // 動かさない場面 (数字・続きの図・場面でない部品) は、そのまま出す
  if (!wipesIn(visual) && !pushesIn(visual)) return <>{children}</>;
  const wipe = wipesIn(visual) ? prog(frame, 0, WIPE_FRAMES, easeOut) : 1;
  const push = pushesIn(visual) ? 1 + (PUSH_SCALE - 1) * prog(frame, 0, Math.max(1, frames)) : 1;
  const wiping = wipe < 1;
  return (
    <div style={{ position: "relative", width: area.width, height: area.height }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: push === 1 ? undefined : `scale(${push})`,
          transformOrigin: "50% 50%",
          clipPath: wiping ? `inset(0 0 ${(1 - wipe) * 100}% 0)` : undefined,
        }}
      >
        {children}
      </div>
      {wiping && (
        <div
          style={{
            position: "absolute",
            left: 0,
            width: "100%",
            top: wipe * area.height,
            height: 4,
            background: C.cyan,
            boxShadow: `0 0 24px 6px ${alpha(C.cyan, 0.8)}, 0 0 60px 14px ${alpha(C.magenta, 0.35)}`,
          }}
        />
      )}
    </div>
  );
}

/** 背景の、点の格子と漂う粒。ゆっくり瞬き、明るい帯が上から下へ流れる。`t` は動きの時刻 (フレーム) */
export function DotField({ width, height, t }: { width: number; height: number; t: number }) {
  const gap = 64;
  const cols = Math.floor(width / gap);
  const rows = Math.floor(height / gap);
  const offsetX = (width - (cols - 1) * gap) / 2;
  const offsetY = (height - (rows - 1) * gap) / 2;
  const wave = ((t * 6) % (height + 600)) - 300;
  const dots = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const x = offsetX + c * gap;
      const y = offsetY + r * gap;
      const twinkle = 0.5 + 0.5 * Math.sin(t / 22 + random(`dot-${i}`) * 6.28);
      const band = Math.max(0, 1 - Math.abs(y - wave) / 180);
      dots.push(
        <circle
          key={i}
          cx={x}
          cy={y}
          r={2.2 + band * 1.4}
          fill={alpha(C.cyan, 0.06 + 0.08 * twinkle + 0.28 * band)}
        />,
      );
    }
  }
  // 漂う粒: 下から上へゆっくり昇り、左右に揺れる
  const motes = Array.from({ length: 16 }, (_, k) => {
    const speed = 0.35 + random(`mote-s-${k}`) * 0.5;
    const baseY = random(`mote-y-${k}`) * (height + 200);
    const y = height + 100 - ((baseY + t * speed) % (height + 200));
    const x = random(`mote-x-${k}`) * width + Math.sin(t / 40 + k) * 24;
    const color = k % 3 === 0 ? C.magenta : C.cyan;
    return <circle key={`m${k}`} cx={x} cy={y} r={3 + (k % 3)} fill={alpha(color, 0.3)} />;
  });
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
      {dots}
      {motes}
    </svg>
  );
}
