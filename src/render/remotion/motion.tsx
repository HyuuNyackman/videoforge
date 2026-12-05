import type { ReactNode } from "react";
import { random, useCurrentFrame } from "remotion";
import type { Rect } from "../layout.js";
import type { RenderVisual } from "../schema.js";
import { Icon } from "./icons.js";
import { alpha } from "./neon.js";
import { BACKDROP_ICON, BACKDROP_ICONS } from "../scene-colors.js";
import { useLook } from "./palette.js";
import { easeOut, prog } from "./scene-parts.js";

// 場面の画面の動き。場面の切り替えの走査線だけを持つ。雰囲気のための寄りは付けない
// (カメラは、画面に収まらないものを追うときだけ。仕組みの図が自分で持つ)。

/** 切り替えの走査線が、上から下へ図を現していくフレーム数 */
export const WIPE_FRAMES = 12;

/** 走査線で現れる場面か。前の文の続きの仕組みは、図を残すので描き直さない */
export function wipesIn(visual: RenderVisual | undefined): boolean {
  if (visual === undefined) return false;
  if (visual.component === "mechanism") return visual.continued !== true;
  // つかみは、走査線を待たずに、題を最初から出す
  return [
    "network",
    "versus",
    "procedure",
    "warning",
    "chart",
    "snippet",
    "stack",
    "timeline",
    "beforeafter",
    "benefits",
    "browser",
  ].includes(visual.component);
}

export function SceneMotion({
  visual,
  area,
  children,
}: {
  visual: RenderVisual | undefined;
  area: Rect;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  // 動かさない場面 (数字・続きの図・場面でない部品) は、そのまま出す
  if (!wipesIn(visual)) return <>{children}</>;
  const wipe = prog(frame, 0, WIPE_FRAMES, easeOut);
  const look = useLook();
  const wiping = wipe < 1;
  return (
    <div style={{ position: "relative", width: area.width, height: area.height }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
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
            background: look.main,
            boxShadow: `0 0 24px 6px ${alpha(look.main, 0.8)}, 0 0 60px 14px ${alpha(look.sub, 0.35)}`,
          }}
        />
      )}
    </div>
  );
}

/** 背景の、点の格子と漂う粒。ゆっくり瞬き、明るい帯が上から下へ流れる。`t` は動きの時刻 (フレーム) */
export function DotField({ width, height, t }: { width: number; height: number; t: number }) {
  const look = useLook();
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
          fill={alpha(look.main, 0.06 + 0.08 * twinkle + 0.28 * band)}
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
    const color = look.main;
    return <circle key={`m${k}`} cx={x} cy={y} r={3 + (k % 3)} fill={alpha(color, 0.3)} />;
  });
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
      {dots}
      {motes}
    </svg>
  );
}

/**
 * 題材のアイコン (安全 = 鍵・盾・錠前、速度 = 稲妻・時計 など) を、小さく薄く、ゆっくり適当な向きに流す背景。
 * 数・大きさ・透明度・速さは `BACKDROP_ICON` (設定)。動画の全場面で共通で、場面をまたいで続く。
 * `t` は動きの時刻 (フレーム)。位置は `t` だけで決まる。
 */
export function PatternLayer({ width, height, t }: { width: number; height: number; t: number }) {
  const { main, pattern } = useLook();
  const names = BACKDROP_ICONS[pattern];
  const { count, size, opacity, speed } = BACKDROP_ICON;
  const between = (seed: string, k: number, range: { min: number; max: number }): number =>
    range.min + random(`${seed}-${k}`) * (range.max - range.min);
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      {Array.from({ length: count }, (_, k) => {
        const px = between("icon-size", k, size);
        const angle = random(`icon-dir-${k}`) * Math.PI * 2;
        const v = between("icon-speed", k, speed);
        // 画面の外から外へ流れる。端を越えたら、反対側から戻る
        const spanX = width + px * 2;
        const spanY = height + px * 2;
        const x = mod(random(`icon-x-${k}`) * spanX + Math.cos(angle) * v * t, spanX) - px;
        const y = mod(random(`icon-y-${k}`) * spanY + Math.sin(angle) * v * t, spanY) - px;
        return (
          <div
            key={k}
            style={{
              position: "absolute",
              left: x,
              top: y,
              opacity: between("icon-opacity", k, opacity),
              transform: `rotate(${(random(`icon-rot-${k}`) - 0.5) * 50}deg)`,
            }}
          >
            <Icon name={names[k % names.length]!} size={px} color={main} strokeWidth={1.6} />
          </div>
        );
      })}
    </div>
  );
}

const mod = (value: number, divisor: number): number => ((value % divisor) + divisor) % divisor;
