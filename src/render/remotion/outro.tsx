import { useCurrentFrame, useVideoConfig } from "remotion";
import { outroRing, type Pt } from "../scene-layout.js";
import { OUTRO_TITLE_IN, outroTiming } from "../scene-timing.js";
import type { RenderVisual } from "../schema.js";
import { Icon } from "./icons.js";
import { C, alpha } from "./neon.js";
import { useLook } from "./palette.js";
import { Bloom, CenterText, Flow, easeOut, hump, lerp, pointOn, prog } from "./scene-parts.js";
import { Stage, fitSize, springAt, type SceneProps } from "./scenes.js";

type Outro = Extract<RenderVisual, { component: "outro" }>;

// 締め: 中央に文の箱は出さない。題の言葉を小さく残し、題材に合った通信・流れの表現で賑やかにする。
//   安全 = 鍵が節点の間を渡り、盾が光る / 速度 = 光の線が走る / データ = 粒が格子を流れて集まる /
//   つながり = 節点と線に粒が流れる / それ以外 = 題の言葉から輪が広がる。
// 主役の動きは、部品の登場と題だけ (時刻は `outroTiming`)。流れる粒・走る光・広がり続ける輪は、背景と同じく数えない。

/** 部品の登場: ばねで現れる (0 → 1、少し行き過ぎる) */
const pop = (frame: number, fps: number, at: number) => springAt(frame, fps, at, 9, 190);

interface Ctx {
  frame: number;
  fps: number;
  area: { width: number; height: number };
  items: number[];
  main: string;
  sub: string;
  /** 中央 */
  c: Pt;
}

/** 円の中のアイコンの節点 */
function NodeDot({
  at,
  icon,
  color,
  size,
  k,
  flash = 0,
}: {
  at: Pt;
  icon: string;
  color: string;
  size: number;
  k: number;
  flash?: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: at.x - size / 2,
        top: at.y - size / 2,
        width: size,
        height: size,
        borderRadius: size / 2,
        boxSizing: "border-box",
        border: `2px solid ${alpha(color, 0.3 + 0.7 * Math.min(1, k))}`,
        background: alpha(C.bg, 0.85),
        boxShadow: `0 0 ${10 + 26 * flash}px ${alpha(color, 0.5 * Math.min(1, k))}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `scale(${0.5 + 0.5 * Math.min(1.1, k)})`,
        opacity: 0.25 + 0.75 * Math.min(1, k),
      }}
    >
      <Icon name={icon} size={size * 0.55} color={color} strokeWidth={1.8} />
    </div>
  );
}

/** 安全: 鍵が節点の間を渡り、最後に盾が光る */
function Shield({ frame, fps, area, items, main, c }: Ctx) {
  const ring = outroRing(area.width, area.height, 5);
  const icons = ["lock", "user", "server", "database", "cloud"];
  const lastNode = items[4] ?? 0;
  const shieldAt = items[5] ?? 0;
  const shield: Pt = { x: c.x, y: c.y - 150 };
  const k = pop(frame, fps, shieldAt);
  const flash = hump(prog(frame, shieldAt - 2, shieldAt + 16));
  const key = (phase: number): Pt | undefined => {
    const t = frame - lastNode;
    if (t < 0) return undefined;
    const u = (t / 34 + phase) % ring.length;
    const i = Math.floor(u);
    return pointOn(ring[i]!, ring[(i + 1) % ring.length]!, u - i);
  };
  return (
    <>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {ring.map((p, i) => {
          const q = ring[(i + 1) % ring.length]!;
          const draw = prog(frame, items[i] ?? 0, (items[i] ?? 0) + 14, easeOut);
          const end = pointOn(p, q, draw);
          return (
            <line
              key={i}
              x1={p.x}
              y1={p.y}
              x2={end.x}
              y2={end.y}
              stroke={alpha(main, 0.3)}
              strokeWidth={2}
            />
          );
        })}
      </svg>
      {ring.map((p, i) => {
        const near = [0, 0.5].reduce((best, phase) => {
          const kp = key(phase);
          return kp === undefined
            ? best
            : Math.max(best, Math.max(0, 1 - Math.hypot(kp.x - p.x, kp.y - p.y) / 90));
        }, 0);
        return (
          <NodeDot
            key={i}
            at={p}
            icon={icons[i]!}
            color={main}
            size={72}
            k={pop(frame, fps, items[i] ?? 0)}
            flash={near}
          />
        );
      })}
      {[0, 0.5].map((phase) => {
        const kp = key(phase);
        if (kp === undefined) return null;
        return (
          <div key={phase} style={{ position: "absolute", left: kp.x - 22, top: kp.y - 22 }}>
            <Icon name="key" size={44} color={C.yellow} glow strokeWidth={2} />
          </div>
        );
      })}
      {frame >= shieldAt - 2 && (
        <>
          <Bloom at={shield} radius={170} color={C.green} strength={0.55 * (0.4 + flash)} />
          <div
            style={{
              position: "absolute",
              left: shield.x - 80,
              top: shield.y - 80,
              transform: `scale(${0.5 + 0.5 * Math.min(1.12, k)})`,
              opacity: Math.min(1, k * 1.5),
            }}
          >
            <Icon name="shield" size={160} color={C.green} glow strokeWidth={1.8} />
          </div>
        </>
      )}
    </>
  );
}

/** 速度: 道が引かれ、光の線が走る。最後に先頭の光 */
function Speed({ frame, fps, area, items, main, sub, c }: Ctx) {
  const lanes = [-330, -200, 200, 330].map((dy) => c.y + dy);
  const head = items[4] ?? 0;
  const k = pop(frame, fps, head);
  return (
    <>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {lanes.map((y, i) => {
          const at = items[i] ?? 0;
          const draw = prog(frame, at, at + 14, easeOut);
          const run = frame - (at + 14);
          const len = 260 + i * 40;
          const speed = 26 + i * 7;
          const x = run < 0 ? -len : ((run * speed) % (area.width + len * 2)) - len;
          return (
            <g key={i}>
              <line
                x1={0}
                y1={y}
                x2={area.width * draw}
                y2={y}
                stroke={alpha(main, 0.25)}
                strokeWidth={2}
              />
              {run >= 0 &&
                [1, 0.6, 0.3].map((f, j) => (
                  <line
                    key={j}
                    x1={x + len * (1 - f)}
                    y1={y}
                    x2={x + len}
                    y2={y}
                    stroke={alpha(j === 0 ? sub : main, 0.35 + 0.35 * (1 - f))}
                    strokeWidth={5 - j}
                    strokeLinecap="round"
                  />
                ))}
            </g>
          );
        })}
      </svg>
      {frame >= head - 2 && (
        <>
          <Bloom at={{ x: c.x, y: c.y - 110 }} radius={150} color={main} strength={0.4} />
          <div
            style={{
              position: "absolute",
              left: c.x - 70,
              top: c.y - 180,
              transform: `scale(${0.5 + 0.5 * Math.min(1.12, k)})`,
              opacity: Math.min(1, k * 1.5),
            }}
          >
            <Icon name="zap" size={140} color={C.yellow} glow strokeWidth={1.8} />
          </div>
        </>
      )}
    </>
  );
}

/** データ: 格子が現れ、粒が格子を流れて、中央の入れ物に集まる */
function Grid({ frame, fps, area, items, main, c }: Ctx) {
  const gap = 110;
  const gridAt = items[0] ?? 0;
  const boxAt = items[1] ?? 0;
  const draw = prog(frame, gridAt, gridAt + 16, easeOut);
  const box: Pt = { x: c.x, y: c.y - 130 };
  const k = pop(frame, fps, boxAt);
  const cols = Math.floor(area.width / gap);
  const rows = Math.floor(area.height / gap);
  const colX = (i: number) => (area.width - cols * gap) / 2 + i * gap;
  const rowY = (i: number) => (area.height - rows * gap) / 2 + i * gap;
  // 粒の道: 箱より上の行の左右の端から、箱の列まで横へ、そのあと箱まで縦へ
  const rowsAbove = Array.from({ length: rows + 1 }, (_, i) => rowY(i)).filter(
    (y) => y < box.y - 20,
  );
  const particles = Array.from({ length: 10 }, (_, p) => {
    const y = rowsAbove[(p * 3) % Math.max(1, rowsAbove.length)] ?? box.y - 200;
    const fromLeft = p % 2 === 0;
    return { y, start: fromLeft ? 0 : area.width, period: 70 + (p % 4) * 12, offset: p * 9 };
  });
  const at = (pt: (typeof particles)[number], t: number): Pt => {
    const u = (((t + pt.offset) % pt.period) / pt.period) * 2;
    return u < 1
      ? { x: lerp(pt.start, box.x, u), y: pt.y }
      : { x: box.x, y: lerp(pt.y, box.y, u - 1) };
  };
  return (
    <>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {Array.from({ length: cols + 1 }, (_, i) => (
          <line
            key={`v${i}`}
            x1={colX(i)}
            y1={0}
            x2={colX(i)}
            y2={area.height * draw}
            stroke={alpha(main, 0.16)}
            strokeWidth={2}
          />
        ))}
        {Array.from({ length: rows + 1 }, (_, i) => (
          <line
            key={`h${i}`}
            x1={0}
            y1={rowY(i)}
            x2={area.width * draw}
            y2={rowY(i)}
            stroke={alpha(main, 0.16)}
            strokeWidth={2}
          />
        ))}
        {frame >= gridAt + 16 &&
          particles.map((pt, p) =>
            [0, 1, 2, 3].map((tail) => {
              const q = at(pt, frame - gridAt - 16 - tail * 2);
              return (
                <circle
                  key={`${p}-${tail}`}
                  cx={q.x}
                  cy={q.y}
                  r={7 - tail}
                  fill={alpha(main, 0.9 - tail * 0.2)}
                />
              );
            }),
          )}
      </svg>
      {frame >= boxAt - 2 && (
        <>
          <Bloom at={box} radius={150} color={main} strength={0.45} />
          <div
            style={{
              position: "absolute",
              left: box.x - 75,
              top: box.y - 75,
              transform: `scale(${0.5 + 0.5 * Math.min(1.12, k)})`,
              opacity: Math.min(1, k * 1.5),
            }}
          >
            <Icon name="database" size={150} color={main} glow strokeWidth={1.8} />
          </div>
        </>
      )}
    </>
  );
}

/** つながり: 節点と線に粒が流れ、中央に集まる */
function Net({ frame, fps, area, items, main, c }: Ctx) {
  const ring = outroRing(area.width, area.height, 6);
  const icons = ["laptop", "monitor", "smartphone", "cpu", "server", "cloud"];
  const centerAt = items[6] ?? 0;
  return (
    <>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {ring.map((p, i) => {
          const at = items[i] ?? 0;
          const draw = prog(frame, at, at + 14, easeOut);
          const end = pointOn(p, c, draw);
          return (
            <g key={i}>
              <line
                x1={p.x}
                y1={p.y}
                x2={end.x}
                y2={end.y}
                stroke={alpha(main, 0.3)}
                strokeWidth={2}
              />
              <Flow
                frame={frame}
                from={p}
                to={c}
                color={main}
                start={at + 14 + (i % 3) * 7}
                travel={46}
                count={6}
                gap={18}
                size={5}
              />
              <Flow
                frame={frame}
                from={c}
                to={p}
                color={C.text}
                start={at + 40 + (i % 3) * 9}
                travel={46}
                count={4}
                gap={30}
                size={4}
              />
            </g>
          );
        })}
      </svg>
      {ring.map((p, i) => (
        <NodeDot
          key={i}
          at={p}
          icon={icons[i]!}
          color={main}
          size={72}
          k={pop(frame, fps, items[i] ?? 0)}
          flash={hump(prog(frame, (items[i] ?? 0) + 14, (items[i] ?? 0) + 30))}
        />
      ))}
      {frame >= centerAt - 2 && (
        <NodeDot
          at={{ x: c.x, y: c.y - 140 }}
          icon="network"
          size={120}
          color={main}
          k={pop(frame, fps, centerAt)}
        />
      )}
    </>
  );
}

/** それ以外: 題の言葉から、輪が広がり続ける */
function Rings({ frame, area, items, main, sub, c }: Ctx) {
  const start = items[0] ?? 0;
  const period = 54;
  return (
    <svg width={area.width} height={area.height} style={{ position: "absolute", left: 0, top: 0 }}>
      {frame >= start &&
        [0, 1, 2].map((i) => {
          const t = (frame - start - i * (period / 3)) / period;
          if (t < 0) return null;
          const p = t % 1;
          const r = 80 + p * Math.min(area.width, area.height) * 0.42;
          return (
            <circle
              key={i}
              cx={c.x}
              cy={c.y}
              r={r}
              fill="none"
              stroke={alpha(i % 2 === 0 ? main : sub, 0.5 * (1 - p))}
              strokeWidth={3}
            />
          );
        })}
    </svg>
  );
}

const EXPRESSIONS = {
  shield: Shield,
  speed: Speed,
  grid: Grid,
  network: Net,
  dots: Rings,
} as const;
/** 題の言葉を置く位置 (中央からの縦のずれ)。表現の部品と重ならない場所 */
const TITLE_DY = { shield: 70, speed: 40, grid: 30, network: 50, dots: 0 } as const;

export function OutroScene({ visual, area, n }: SceneProps<Outro>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const pattern = visual.pattern ?? "dots";
  const t = outroTiming(n, pattern);
  const c: Pt = { x: area.width / 2, y: area.height / 2 };
  const Expression = EXPRESSIONS[pattern];
  const text = visual.title ?? "";
  const show = prog(frame, t.title, t.title + OUTRO_TITLE_IN, easeOut);
  const size = fitSize(text, area.width - 160, 84);
  const y = c.y + TITLE_DY[pattern];
  return (
    <Stage area={area}>
      <Expression
        frame={frame}
        fps={fps}
        area={area}
        items={t.items}
        main={look.main}
        sub={look.sub}
        c={c}
      />
      {text !== "" && (
        <>
          <div
            style={{
              position: "absolute",
              left: 0,
              top: y - size,
              width: area.width,
              height: size * 2,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: show,
              transform: `translateY(${(1 - show) * 14}px)`,
            }}
          >
            <CenterText text={text} size={size} color={look.main} weight={900} glow={1.1} />
          </div>
          <div
            style={{
              position: "absolute",
              left: c.x - 70,
              top: y + size * 0.9,
              width: 140,
              height: 6,
              borderRadius: 3,
              background: look.main,
              boxShadow: `0 0 18px ${alpha(look.main, 0.8)}`,
              opacity: show,
              transform: `scaleX(${show})`,
            }}
          />
        </>
      )}
    </Stage>
  );
}
