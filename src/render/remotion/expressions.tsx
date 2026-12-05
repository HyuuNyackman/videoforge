import { spring } from "remotion";
import { outroRing, type Pt } from "../scene-layout.js";
import type { BackdropPattern } from "../scene-colors.js";
import { Icon } from "./icons.js";
import { C, alpha } from "./neon.js";
import { Bloom, Flow, easeOut, hump, lerp, pointOn, prog } from "./scene-parts.js";

// つかみの、題材の通信・流れの表現。題の言葉 (グリッチ) は、領域の中央に重ねて出るので、
// 絵は、中央の少し上 (`hub`) と、周りに置く。
//   安全 = 鍵が節点を渡り、悪い更新が混ざって盾が弾く / 速度 = 速さの違う光の線が走る /
//   データ = 粒が降り、行が組み上がり、問い合わせの光が 1 行を拾う /
//   つながり = 節点と線に粒が流れる / それ以外 = 題の言葉から輪が広がる。
// 主役の動きは、部品の登場だけ (時刻は `hookTiming`)。流れる粒・走る光・広がり続ける輪・弾く動きの繰り返しは、背景と同じく数えない。

/** 絵の中心 (`hub`) の、領域の中央からの縦のずれ。題の言葉と重ならない高さ */
export const HUB_DY = -300;

const pop = (frame: number, fps: number, at: number): number =>
  spring({ frame: frame - at, fps, config: { damping: 9, stiffness: 190, mass: 0.6 } });

interface Ctx {
  frame: number;
  fps: number;
  area: { width: number; height: number };
  items: number[];
  main: string;
  sub: string;
  hub: Pt;
}

const full = (area: Ctx["area"]): React.CSSProperties => ({
  position: "absolute",
  left: 0,
  top: 0,
  width: area.width,
  height: area.height,
});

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

/** 大きなアイコン (ばねで現れ、やわらかい光を伴う) */
function HubIcon({
  at,
  name,
  color,
  k,
  size = 150,
  boost = 0,
}: {
  at: Pt;
  name: string;
  color: string;
  k: number;
  size?: number;
  /** 弾いたときなどの一瞬の強まり (0〜1) */
  boost?: number;
}) {
  if (k <= 0.01) return null;
  return (
    <>
      <Bloom at={at} radius={size * 1.1} color={color} strength={0.4 + 0.4 * boost} />
      <div
        style={{
          position: "absolute",
          left: at.x - size / 2,
          top: at.y - size / 2,
          transform: `scale(${(0.5 + 0.5 * Math.min(1.12, k)) * (1 + 0.14 * boost)})`,
          opacity: Math.min(1, k * 1.5),
        }}
      >
        <Icon name={name} size={size} color={color} glow strokeWidth={1.8} />
      </div>
    </>
  );
}

/** 安全: 鍵が節点を渡る。ときどき悪い更新 (赤) が混ざり、盾が弾く */
function Shield({ frame, fps, area, items, main, hub }: Ctx) {
  const ring = outroRing(area.width, area.height, 5);
  const icons = ["lock", "user", "server", "database", "cloud"];
  const lastNode = items[4] ?? 0;
  const shieldAt = items[5] ?? 0;
  const k = pop(frame, fps, shieldAt);
  const key = (phase: number): Pt | undefined => {
    const t = frame - lastNode;
    if (t < 0) return undefined;
    const u = (t / 34 + phase) % ring.length;
    const i = Math.floor(u);
    return pointOn(ring[i]!, ring[(i + 1) % ring.length]!, u - i);
  };
  // 悪い更新: 96 フレームごとに、節点の 1 つから盾へ向かい、盾に弾かれて戻り、消える
  const CYCLE = 96;
  const HIT = 50;
  const t0 = shieldAt + 6;
  const bad = (() => {
    const t = frame - t0;
    if (t < 0) return undefined;
    const from = ring[(Math.floor(t / CYCLE) * 2) % ring.length]!;
    const local = t % CYCLE;
    if (local < HIT)
      return { p: pointOn(from, hub, easeOut(local / HIT) * 0.8), local, from, alpha: 1 };
    const back = prog(local, HIT, HIT + 22, easeOut);
    return { p: pointOn(from, hub, lerp(0.8, 0.45, back)), local, from, alpha: 1 - back };
  })();
  const hit = bad === undefined ? 0 : hump(prog(bad.local, HIT - 2, HIT + 16));
  const hitRing = bad === undefined ? 0 : prog(bad.local, HIT, HIT + 18, easeOut);
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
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
        {bad !== undefined && bad.alpha > 0 && (
          <line
            x1={bad.from.x}
            y1={bad.from.y}
            x2={bad.p.x}
            y2={bad.p.y}
            stroke={alpha(C.red, 0.35 * bad.alpha)}
            strokeWidth={3}
            strokeDasharray="6 8"
          />
        )}
        {hitRing > 0 && hitRing < 1 && (
          <>
            <circle
              cx={hub.x}
              cy={hub.y}
              r={90 + 90 * hitRing}
              fill="none"
              stroke={alpha(C.green, 1 - hitRing)}
              strokeWidth={5}
            />
            <circle
              cx={hub.x}
              cy={hub.y}
              r={60 + 150 * hitRing}
              fill="none"
              stroke={alpha(C.red, 0.7 * (1 - hitRing))}
              strokeWidth={3}
            />
          </>
        )}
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
      <HubIcon at={hub} name="shield" color={C.green} k={k} boost={hit} />
      {bad !== undefined && bad.alpha > 0 && (
        <div
          style={{
            position: "absolute",
            left: bad.p.x - 28,
            top: bad.p.y - 28,
            opacity: bad.alpha,
          }}
        >
          <Icon name="alert" size={56} color={C.red} glow strokeWidth={2.2} />
        </div>
      )}
    </>
  );
}

/** 速度: 速さの違う光の線を重ねて走らせる。線は太く、尾と光を強く */
function Speed({ frame, fps, area, items, main, sub, hub }: Ctx) {
  const c = area.height / 2;
  const lanes = [-520, -410, -190, 190, 310, 430].map((dy) => c + dy);
  const head = items[4] ?? 0;
  const k = pop(frame, fps, head);
  const streak = (
    key: string,
    y: number,
    x: number,
    len: number,
    w: number,
    color: string,
    power: number,
  ) => (
    <g key={key}>
      {/* 尾: 先頭ほど明るく太い。外側の広いにじみ → 芯 */}
      {[0, 1, 2, 3].map((j) => {
        const f = (j + 1) / 4;
        return (
          <line
            key={j}
            x1={x + len * (1 - f)}
            y1={y}
            x2={x + len}
            y2={y}
            stroke={alpha(color, (0.18 + 0.22 * f) * power)}
            strokeWidth={w * (0.5 + 0.5 * f)}
            strokeLinecap="round"
          />
        );
      })}
      <circle cx={x + len} cy={y} r={w * 2.6} fill={alpha(color, 0.28 * power)} />
      <circle cx={x + len} cy={y} r={w * 1.1} fill={alpha(C.text, 0.95 * power)} />
    </g>
  );
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
        {lanes.map((y, i) => {
          const at = items[Math.min(i, 3)] ?? 0;
          const draw = prog(frame, at, at + 14, easeOut);
          const run = frame - (at + 14);
          const span = area.width + 700;
          // 速い線 (太い) と遅い線 (細い) を重ねる
          const fastX = ((run * (52 + i * 6)) % span) - 500;
          const slowX = ((run * (16 + i * 3) + i * 250) % span) - 300;
          return (
            <g key={i}>
              <line
                x1={0}
                y1={y}
                x2={area.width * draw}
                y2={y}
                stroke={alpha(main, 0.2)}
                strokeWidth={3}
              />
              {run >= 0 && streak(`s${i}`, y, slowX, 220, 5, sub, 0.7)}
              {run >= 0 && streak(`f${i}`, y, fastX, 460, 11, i % 2 === 0 ? main : sub, 1)}
            </g>
          );
        })}
      </svg>
      <HubIcon at={hub} name="zap" color={C.yellow} k={k} />
    </>
  );
}

/** データ: 粒が降り、行が組み上がり、問い合わせの光が 1 行を拾う */
function Grid({ frame, fps, area, items, main, hub }: Ctx) {
  const COLS = 5;
  const ROWS = 6;
  const gap = 10;
  const width = Math.min(area.width - 60, 880);
  const cellW = (width - gap * (COLS - 1)) / COLS;
  const cellH = 54;
  const left = (area.width - width) / 2;
  const top = area.height / 2 + 150;
  const cell = (r: number, c: number) => ({
    x: left + c * (cellW + gap),
    y: top + r * (cellH + gap),
  });
  const dropAt = items[0] ?? 0;
  const rowsAt = items[1] ?? 0;
  const queryAt = items[2] ?? 0;
  const PICK = 3;
  const k = pop(frame, fps, dropAt);
  // 問い合わせの光: 左上から降り、拾う行を左から右へ走る
  const down = prog(frame, queryAt, queryAt + 10, easeOut);
  const across = prog(frame, queryAt + 8, queryAt + 22, easeOut);
  const picked = prog(frame, queryAt + 20, queryAt + 30);
  const pickPulse = hump(prog(frame, queryAt + 20, queryAt + 36));
  const pickY = cell(PICK, 0).y + cellH / 2;
  const sweep = { x: left + (width - 0) * across, y: lerp(top - 40, pickY, down) };
  // 降る粒
  const drops = Array.from({ length: 14 }, (_, p) => {
    const r = (p * 2) % ROWS;
    const c = (p * 3) % COLS;
    const land = dropAt + 6 + p * 2;
    const t = prog(frame, land - 16, land, (x) => x * x);
    const to = cell(r, c);
    return { t, x: to.x + cellW / 2, y: lerp(top - 380, to.y + cellH / 2, t), land };
  });
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
        {Array.from({ length: ROWS }, (_, r) =>
          Array.from({ length: COLS }, (_, c) => {
            const p = cell(r, c);
            const build = prog(frame, rowsAt + r * 4, rowsAt + r * 4 + 8, easeOut);
            const isPick = r === PICK;
            const lit = isPick ? picked : 0;
            const faded = frame >= queryAt + 20 && !isPick ? 0.45 : 1;
            return (
              <g key={`${r}-${c}`} opacity={faded}>
                <rect
                  x={p.x}
                  y={p.y}
                  width={cellW}
                  height={cellH}
                  rx={10}
                  fill="none"
                  stroke={alpha(main, 0.2)}
                  strokeWidth={2}
                />
                <rect
                  x={p.x}
                  y={p.y + cellH * (1 - build)}
                  width={cellW}
                  height={cellH * build}
                  rx={10}
                  fill={alpha(
                    isPick && lit > 0 ? C.green : main,
                    (0.12 + 0.2 * lit) * (build > 0 ? 1 : 0),
                  )}
                  stroke={alpha(isPick && lit > 0 ? C.green : main, 0.75 * build)}
                  strokeWidth={isPick && lit > 0 ? 3 : 2}
                />
              </g>
            );
          }),
        )}
        {drops.map((d, p) =>
          d.t > 0 && d.t < 1 ? (
            <g key={p}>
              <line
                x1={d.x}
                y1={d.y - 40}
                x2={d.x}
                y2={d.y}
                stroke={alpha(main, 0.35)}
                strokeWidth={3}
              />
              <circle cx={d.x} cy={d.y} r={8} fill={main} />
            </g>
          ) : null,
        )}
        {down > 0 && picked < 1 && (
          <g>
            <line
              x1={left - 14}
              y1={top - 40}
              x2={left - 14}
              y2={sweep.y}
              stroke={alpha(C.yellow, 0.7)}
              strokeWidth={5}
              strokeLinecap="round"
            />
            {across > 0 && (
              <>
                <line
                  x1={left}
                  y1={pickY}
                  x2={sweep.x}
                  y2={pickY}
                  stroke={alpha(C.yellow, 0.8)}
                  strokeWidth={8}
                  strokeLinecap="round"
                />
                <circle cx={sweep.x} cy={pickY} r={22} fill={alpha(C.yellow, 0.35)} />
                <circle cx={sweep.x} cy={pickY} r={9} fill={C.text} />
              </>
            )}
          </g>
        )}
        {picked > 0 && picked <= 1 && pickPulse > 0 && (
          <rect
            x={left - 8 - 20 * pickPulse}
            y={cell(PICK, 0).y - 8 - 6 * pickPulse}
            width={width + 16 + 40 * pickPulse}
            height={cellH + 16 + 12 * pickPulse}
            rx={14}
            fill="none"
            stroke={alpha(C.green, 1 - pickPulse * 0.6)}
            strokeWidth={4}
          />
        )}
        {/* 拾った行から、入れ物へ粒が上がる */}
        {picked >= 1 && (
          <Flow
            frame={frame}
            from={{ x: area.width / 2, y: cell(PICK, 0).y }}
            to={{ x: hub.x, y: hub.y + 70 }}
            color={C.green}
            start={queryAt + 32}
            travel={40}
            count={8}
            gap={14}
            size={6}
          />
        )}
      </svg>
      <HubIcon at={hub} name="database" color={main} k={k} boost={pickPulse} />
      {picked > 0.5 && (
        <div
          style={{
            position: "absolute",
            left: left + width - 56,
            top: pickY - 22,
            transform: `scale(${Math.min(1.2, picked)})`,
          }}
        >
          <Icon name="check" size={44} color={C.green} glow strokeWidth={3} />
        </div>
      )}
    </>
  );
}

/** つながり: 節点と線に粒が流れ、中央に集まる */
function Net({ frame, fps, area, items, main, hub }: Ctx) {
  const ring = outroRing(area.width, area.height, 6);
  const icons = ["laptop", "monitor", "smartphone", "cpu", "server", "cloud"];
  const centerAt = items[6] ?? 0;
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
        {ring.map((p, i) => {
          const at = items[i] ?? 0;
          const draw = prog(frame, at, at + 14, easeOut);
          const end = pointOn(p, hub, draw);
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
                to={hub}
                color={main}
                start={at + 14 + (i % 3) * 7}
                travel={46}
                count={6}
                gap={18}
                size={5}
              />
              <Flow
                frame={frame}
                from={hub}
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
        <NodeDot at={hub} icon="network" size={120} color={main} k={pop(frame, fps, centerAt)} />
      )}
    </>
  );
}

/** それ以外: 題の言葉から、輪が広がり続ける */
function Rings({ frame, area, items, main, sub }: Ctx) {
  const start = items[0] ?? 0;
  const period = 54;
  const c = { x: area.width / 2, y: area.height / 2 };
  return (
    <svg width={area.width} height={area.height} style={full(area)}>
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

export function Expression({ pattern, ...ctx }: Ctx & { pattern: BackdropPattern }) {
  const Draw = EXPRESSIONS[pattern];
  return <Draw {...ctx} />;
}
