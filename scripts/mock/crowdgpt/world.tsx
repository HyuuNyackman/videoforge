// 世界地図風の点の格子と、その上で灯る PC。冒頭 (つかみ〜題) と、締めの引きで使う。
import { random, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Icon } from "../icons.js";
import { alpha } from "../tokens.js";
import { Flow, pointOn } from "./flow.js";
import { hump, prog, easeOut, pulse } from "./math.js";
import { C, type Pt } from "./theme.js";

/** 大陸のおおまかな楕円 (中心、半径)。点の格子をここだけ残して、地図に見せる */
const LAND = [
  { x: 430, y: 300, rx: 250, ry: 150 },
  { x: 560, y: 580, rx: 90, ry: 175 },
  { x: 960, y: 262, rx: 115, ry: 72 },
  { x: 985, y: 520, rx: 135, ry: 175 },
  { x: 1390, y: 300, rx: 340, ry: 155 },
  { x: 1560, y: 650, rx: 125, ry: 72 },
] as const;

const GRID = 26;

const DOTS: Pt[] = (() => {
  const out: Pt[] = [];
  for (let y = 100; y < 830; y += GRID) {
    for (let x = 70; x < 1860; x += GRID) {
      const inside = LAND.some((l) => ((x - l.x) / l.rx) ** 2 + ((y - l.y) / l.ry) ** 2 <= 1);
      if (inside) out.push({ x: x + (Math.floor(y / GRID) % 2) * (GRID / 2), y });
    }
  }
  return out;
})();

/** 灯る PC の位置 (地図の上) と、灯る順 */
export const WORLD_PCS: readonly Pt[] = [
  { x: 330, y: 260 },
  { x: 470, y: 340 },
  { x: 560, y: 210 },
  { x: 400, y: 430 },
  { x: 560, y: 520 },
  { x: 610, y: 660 },
  { x: 880, y: 240 },
  { x: 1050, y: 300 },
  { x: 930, y: 540 },
  { x: 1040, y: 610 },
  { x: 1240, y: 250 },
  { x: 1420, y: 340 },
  { x: 1580, y: 240 },
  { x: 1320, y: 440 },
  { x: 1680, y: 400 },
  { x: 1560, y: 650 },
];
/** 灯る順 (地図の上をあちこちに飛ぶように) */
const LIGHT_ORDER = [3, 11, 7, 0, 14, 5, 9, 1, 13, 15, 4, 10, 2, 8, 12, 6];

/** 近い 2 台どうしを結ぶ (重なりは除く) */
const NEAR_LINKS: [number, number][] = (() => {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  WORLD_PCS.forEach((a, i) => {
    WORLD_PCS.map((b, j) => ({ j, d: Math.hypot(a.x - b.x, a.y - b.y) }))
      .filter((o) => o.j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2)
      .forEach(({ j }) => {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push([i, j]);
      });
  });
  return out;
})();

export const HUB: Pt = { x: 960, y: 440 };

export interface WorldProps {
  /** 最初の PC が灯るフレーム。灯る間隔は `lightGap` フレーム */
  lightStart: number;
  lightGap: number;
  /** 近くの PC どうしの線が引かれ始めるフレーム (負の大きな値なら最初から出ている) */
  linkStart: number;
  /** 締めの引き: 全部の PC から中央の網へ、粒が流れ続ける */
  hub?: boolean;
}

export function World({ lightStart, lightGap, linkStart, hub = false }: WorldProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const lit = (i: number): number => {
    const order = LIGHT_ORDER.indexOf(i);
    return spring({
      frame: frame - (lightStart + order * lightGap),
      fps,
      config: { damping: 9, stiffness: 190, mass: 0.6 },
    });
  };
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {DOTS.map((d, i) => {
          // 走査の波が、左から右へ点を明るくする
          const wave = Math.max(0, 1 - Math.abs(((frame * 9) % 2600) - 300 - d.x) / 160);
          const tw = 0.22 + 0.1 * random(`dot-${i}`) + wave * 0.35;
          return (
            <circle key={i} cx={d.x} cy={d.y} r={2.6} fill={alpha(C.cyan, Math.min(0.8, tw))} />
          );
        })}
        {!hub &&
          NEAR_LINKS.map(([a, b], i) => {
            const pa = WORLD_PCS[a];
            const pb = WORLD_PCS[b];
            if (!pa || !pb) return null;
            const t0 = linkStart + i * 2.5;
            const k = prog(frame, t0, t0 + 18, easeOut);
            if (k <= 0) return null;
            const mid = { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k };
            return (
              <g key={i}>
                <line
                  x1={pa.x}
                  y1={pa.y}
                  x2={mid.x}
                  y2={mid.y}
                  stroke={alpha(C.cyan, 0.5)}
                  strokeWidth={2}
                />
                <Flow
                  from={pa}
                  to={pb}
                  color={C.cyan}
                  start={t0 + 20 + (i % 5) * 9}
                  travel={46}
                  count={1}
                  gap={0}
                  size={4}
                  period={90 + (i % 4) * 14}
                />
              </g>
            );
          })}
        {hub &&
          WORLD_PCS.map((p, i) => {
            const draw = prog(frame, lightStart + i * 1.5, lightStart + i * 1.5 + 14, easeOut);
            const end = pointOn(p, HUB, draw, i % 2 === 0 ? 24 : -24);
            return (
              <g key={i}>
                <line
                  x1={p.x}
                  y1={p.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={alpha(C.cyan, 0.3)}
                  strokeWidth={2}
                />
                <Flow
                  from={HUB}
                  to={p}
                  color={C.cyan}
                  start={lightStart + 20 + i * 3}
                  travel={60}
                  count={1}
                  gap={0}
                  size={4.5}
                  period={84}
                  bend={i % 2 === 0 ? 24 : -24}
                />
                <Flow
                  from={p}
                  to={HUB}
                  color={C.yellow}
                  start={lightStart + 50 + i * 4}
                  travel={60}
                  count={1}
                  gap={0}
                  size={4.5}
                  period={96}
                  bend={i % 2 === 0 ? -24 : 24}
                />
              </g>
            );
          })}
      </svg>
      {WORLD_PCS.map((p, i) => {
        const k = lit(i);
        if (k <= 0.01) return null;
        const born = frame - (lightStart + LIGHT_ORDER.indexOf(i) * lightGap);
        const ring = prog(born, 0, 26, easeOut);
        return (
          <div key={i} style={{ position: "absolute", left: p.x, top: p.y, width: 0, height: 0 }}>
            <div
              style={{
                position: "absolute",
                left: -70,
                top: -70,
                width: 140,
                height: 140,
                borderRadius: 70,
                background: `radial-gradient(circle, ${alpha(C.cyan, 0.45 * Math.min(1, k))} 0%, transparent 70%)`,
              }}
            />
            {ring > 0 && ring < 1 && (
              <div
                style={{
                  position: "absolute",
                  left: -20 - ring * 50,
                  top: -20 - ring * 50,
                  width: 40 + ring * 100,
                  height: 40 + ring * 100,
                  borderRadius: "50%",
                  border: `2px solid ${alpha(C.cyan, 0.8 * (1 - ring))}`,
                }}
              />
            )}
            <div
              style={{
                position: "absolute",
                left: -24,
                top: -24,
                transform: `scale(${k * (1 + 0.06 * hump(pulse(frame, 60, i * 11)))})`,
              }}
            >
              <Icon name="monitor" size={48} color={C.cyan} glow strokeWidth={1.8} />
            </div>
          </div>
        );
      })}
      {hub && <HubModel start={lightStart} />}
    </div>
  );
}

/** 締めの引きの中央: 全体のモデル (網のアイコン) */
function HubModel({ start }: { start: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const k = spring({ frame: frame - start, fps, config: { damping: 12, stiffness: 120 } });
  return (
    <div
      style={{
        position: "absolute",
        left: HUB.x,
        top: HUB.y,
        transform: `scale(${k})`,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: -170,
          top: -170,
          width: 340,
          height: 340,
          background: `radial-gradient(circle, ${alpha(C.cyan, 0.4)} 0%, transparent 68%)`,
        }}
      />
      <div style={{ position: "absolute", left: -70, top: -70 }}>
        <Icon name="brainCircuit" size={140} color={C.text} glow strokeWidth={1.6} />
      </div>
    </div>
  );
}
