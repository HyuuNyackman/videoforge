import type { ReactNode } from "react";
import { random, useCurrentFrame } from "remotion";
import type { Rect } from "../layout.js";
import type { RenderVisual } from "../schema.js";
import { Icon } from "./icons.js";
import { alpha } from "./neon.js";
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
  return ["hook", "network", "versus", "procedure", "warning"].includes(visual.component);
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

/** 背景の模様の置き場所を決める乱数 (模様ごとに、場所は決まっている) */
const at = (seed: string, k: number, max: number): number => random(`${seed}-${k}`) * max;

/**
 * 題材の背景の模様。安全 = 鍵と盾の線、速度 = 流れる線、データ = 格子、つながり = 節点と線。
 * `strength` は 0〜1 (動画の途中は弱く、締めでは強くする)。`t` は動きの時刻 (フレーム)。
 */
export function PatternLayer({
  width,
  height,
  t,
  strength,
}: {
  width: number;
  height: number;
  t: number;
  strength: number;
}) {
  const { main, pattern } = useLook();
  if (pattern === "dots" || strength <= 0) return null;
  if (pattern === "shield") {
    const names = ["key", "shield", "lock"] as const;
    return (
      <div style={{ position: "absolute", inset: 0, opacity: 0.16 * strength }}>
        {Array.from({ length: 14 }, (_, k) => {
          const size = 90 + at("sz", k, 90);
          const x = at("x", k, width - size);
          const y = (at("y", k, height) - t * (0.25 + at("v", k, 0.3)) + height) % height;
          return (
            <div
              key={k}
              style={{ position: "absolute", left: x, top: y, opacity: 0.5 + at("o", k, 0.5) }}
            >
              <Icon name={names[k % names.length]!} size={size} color={main} strokeWidth={1.4} />
            </div>
          );
        })}
      </div>
    );
  }
  if (pattern === "speed") {
    return (
      <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
        {Array.from({ length: 16 }, (_, k) => {
          const len = 160 + at("l", k, 360);
          const speed = 14 + at("v", k, 22);
          const x = ((at("x", k, width + len) + t * speed) % (width + len * 2)) - len;
          const y = 80 + at("y", k, height - 160);
          return (
            <line
              key={k}
              x1={x}
              y1={y}
              x2={x + len}
              y2={y}
              stroke={alpha(main, 0.22 * strength)}
              strokeWidth={2 + (k % 3)}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    );
  }
  if (pattern === "grid") {
    const gap = 120;
    const shift = (t * 0.4) % gap;
    return (
      <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
        {Array.from({ length: Math.ceil(width / gap) + 1 }, (_, i) => (
          <line
            key={`v${i}`}
            x1={i * gap}
            y1={0}
            x2={i * gap}
            y2={height}
            stroke={alpha(main, 0.12 * strength)}
            strokeWidth={2}
          />
        ))}
        {Array.from({ length: Math.ceil(height / gap) + 2 }, (_, i) => (
          <line
            key={`h${i}`}
            x1={0}
            y1={i * gap - shift}
            x2={width}
            y2={i * gap - shift}
            stroke={alpha(main, 0.12 * strength)}
            strokeWidth={2}
          />
        ))}
      </svg>
    );
  }
  // network: 節点を線でつなぐ
  const pts = Array.from({ length: 9 }, (_, k) => ({
    x: at("nx", k, width),
    y: at("ny", k, height) + Math.sin(t / 50 + k) * 10,
  }));
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
      {pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length]!;
        const r = pts[(i + 3) % pts.length]!;
        return (
          <g key={i}>
            <line
              x1={p.x}
              y1={p.y}
              x2={q.x}
              y2={q.y}
              stroke={alpha(main, 0.14 * strength)}
              strokeWidth={2}
            />
            <line
              x1={p.x}
              y1={p.y}
              x2={r.x}
              y2={r.y}
              stroke={alpha(main, 0.08 * strength)}
              strokeWidth={2}
            />
            <circle cx={p.x} cy={p.y} r={7} fill={alpha(main, 0.3 * strength)} />
          </g>
        );
      })}
    </svg>
  );
}
