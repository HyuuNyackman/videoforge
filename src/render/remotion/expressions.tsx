import { spring } from "remotion";
import { outroRing, type Pt } from "../scene-layout.js";
import type { BackdropPattern } from "../scene-colors.js";
import { Icon } from "./icons.js";
import { C, alpha } from "./neon.js";
import { Bloom, Flow, easeInOut, easeOut, hump, lerp, pointOn, prog } from "./scene-parts.js";
import {
  RACE,
  SHIELD_BEATS,
  keyholeTurn,
  raceBeat,
  raceCrossing,
  shieldBeat,
} from "../expression-beats.js";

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
  turn = 0,
}: {
  at: Pt;
  icon: string;
  color: string;
  size: number;
  k: number;
  flash?: number;
  /** アイコンが回る角度 (度)。鍵穴が回る */
  turn?: number;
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
      <div style={{ transform: `rotate(${turn}deg)`, display: "flex" }}>
        <Icon name={icon} size={size * 0.55} color={color} strokeWidth={1.8} />
      </div>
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
  dx = 0,
  dy = 0,
}: {
  at: Pt;
  name: string;
  color: string;
  k: number;
  size?: number;
  /** 弾いたときなどの一瞬の強まり (0〜1) */
  boost?: number;
  /** 体当たりなどのずれ (px) */
  dx?: number;
  dy?: number;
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
          transform: `translate(${dx}px, ${dy}px) scale(${(0.5 + 0.5 * Math.min(1.12, k)) * (1 + 0.14 * boost)})`,
          opacity: Math.min(1, k * 1.5),
        }}
      >
        <Icon name={name} size={size} color={color} glow strokeWidth={1.8} />
      </div>
    </>
  );
}

/** 安全: 鍵が節点を渡り、着くと鍵穴が回る。ときどき悪い更新が来て、盾が体当たりでブロックし、小さく弾ける */
function Shield({ frame, fps, area, items, main, hub }: Ctx) {
  const ring = outroRing(area.width, area.height, 5);
  const icons = ["lock", "user", "server", "database", "cloud"];
  const lastNode = items[4] ?? 0;
  const shieldAt = items[5] ?? 0;
  const k = pop(frame, fps, shieldAt);
  const phases = [0, 0.5];
  const { keyLap, cycle } = SHIELD_BEATS;
  const key = (phase: number): { p: Pt; u: number } | undefined => {
    const t = frame - lastNode;
    if (t < 0) return undefined;
    const u = (t / keyLap + phase) % ring.length;
    const i = Math.floor(u);
    return { p: pointOn(ring[i]!, ring[(i + 1) % ring.length]!, u - i), u: u - i };
  };
  // 悪い更新: 周期ごとに、節点の 1 つから盾へ向かう
  // 短いつかみでも見えるよう、盾が現れる少し前から、最初の悪い更新が来る
  const t0 = shieldAt - 10;
  const cycleAt = frame - t0;
  const bad = (() => {
    if (cycleAt < 0) return undefined;
    const from = ring[(Math.floor(cycleAt / cycle) * 2) % ring.length]!;
    const beat = shieldBeat(cycleAt % cycle);
    const dir = { x: from.x - hub.x, y: from.y - hub.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    return {
      from,
      beat,
      unit: { x: dir.x / len, y: dir.y / len },
      p: pointOn(from, hub, beat.approach * 0.8),
    };
  })();
  const lunge = bad?.beat.lunge ?? 0;
  const hit = bad === undefined ? 0 : hump(prog(bad.beat.burst, 0, 0.9));
  const burst = bad?.beat.burst ?? 0;
  // 当たった所 (盾の縁)
  const contact =
    bad === undefined ? hub : { x: hub.x + bad.unit.x * 95, y: hub.y + bad.unit.y * 95 };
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
        {bad !== undefined && bad.beat.packet && (
          <line
            x1={bad.from.x}
            y1={bad.from.y}
            x2={bad.p.x}
            y2={bad.p.y}
            stroke={alpha(C.red, 0.35)}
            strokeWidth={3}
            strokeDasharray="6 8"
          />
        )}
        {burst > 0 && burst < 1 && (
          <>
            <circle
              cx={contact.x}
              cy={contact.y}
              r={20 + 70 * burst}
              fill="none"
              stroke={alpha(C.green, 1 - burst)}
              strokeWidth={5}
            />
            {Array.from({ length: 8 }, (_, j) => {
              // 小さく弾ける: ウイルスのかけらが、盾の外へ飛ぶ
              const a = (j / 8) * Math.PI * 2;
              const d = 20 + 90 * easeOut(burst);
              return (
                <circle
                  key={j}
                  cx={contact.x + Math.cos(a) * d}
                  cy={contact.y + Math.sin(a) * d}
                  r={7 * (1 - burst)}
                  fill={C.red}
                  opacity={1 - burst}
                />
              );
            })}
          </>
        )}
      </svg>
      {ring.map((p, i) => {
        const near = phases.reduce((best, phase) => {
          const kp = key(phase);
          return kp === undefined
            ? best
            : Math.max(best, Math.max(0, 1 - Math.hypot(kp.p.x - p.x, kp.p.y - p.y) / 90));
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
            turn={keyholeTurn(frame, i, ring.length, phases, lastNode)}
          />
        );
      })}
      {phases.map((phase) => {
        const kp = key(phase);
        if (kp === undefined) return null;
        // 節点に着く直前、鍵は穴に差し込まれるように縮みながら回る
        const insert = prog(kp.u, 0.8, 1);
        return (
          <div
            key={phase}
            style={{
              position: "absolute",
              left: kp.p.x - 22,
              top: kp.p.y - 22,
              transform: `rotate(${90 * insert}deg) scale(${1 - 0.5 * insert})`,
            }}
          >
            <Icon name="key" size={44} color={C.yellow} glow strokeWidth={2} />
          </div>
        );
      })}
      <HubIcon
        at={hub}
        name="shield"
        color={C.green}
        k={k}
        boost={hit}
        dx={bad === undefined ? 0 : bad.unit.x * 60 * lunge}
        dy={bad === undefined ? 0 : bad.unit.y * 60 * lunge}
      />
      {bad !== undefined && bad.beat.packet && (
        <div
          style={{
            position: "absolute",
            left: bad.p.x - 28,
            top: bad.p.y - 28,
            transform: `rotate(${Math.sin(frame * 0.9) * 14}deg)`,
          }}
        >
          <Icon name="alert" size={56} color={C.red} glow strokeWidth={2.2} />
        </div>
      )}
    </>
  );
}

/** 速度に出す、小さな出来事の置き場。題の下の走路 (縦) と、時計・旗の横の位置 */
const raceLane = (area: Ctx["area"]) => ({
  y: area.height / 2 + 250,
  clockX: area.width * 0.42,
  flagX: area.width - 110,
  startX: -70,
});

/** ロケットが題の真上を通り過ぎるフレーム (つかみの先頭から)。題の言葉が風で揺れる時刻 */
export function speedPassFrame(items: readonly number[], width: number): number {
  const lane = raceLane({ width, height: 0 });
  const end = lane.flagX - 90;
  return (items[2] ?? 0) + raceCrossing((width / 2 - lane.startX) / (end - lane.startX));
}

/** 速度: 光の線は、背景として薄く。小さなロケットが、時計を置いて走り、題の横を抜け、旗の前でぴたっと止まって跳ねる */
function Speed({ frame, fps, area, items, main, sub }: Ctx) {
  const c = area.height / 2;
  const lanes = [-520, -410, -190, 190, 310, 430].map((dy) => c + dy);
  const draw = prog(frame, 0, 20, easeOut);
  const lane = raceLane(area);
  const clockAt = items[0] ?? 0;
  const flagAt = items[1] ?? 0;
  const launch = items[2] ?? 0;
  const end = lane.flagX - 90;
  const beat = raceBeat(frame - launch);
  const rx = lerp(lane.startX, end, beat.x);
  const running = frame >= launch;
  const passClock = launch + raceCrossing((lane.clockX - lane.startX) / (end - lane.startX));
  const left = frame >= passClock ? prog(frame, passClock, passClock + 24, easeOut) : 0;
  const stopAt = launch + RACE.run;
  const wave =
    frame >= stopAt ? Math.sin((frame - stopAt) * 0.8) * 12 * Math.exp(-(frame - stopAt) / 24) : 0;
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
      {[0, 1, 2].map((j) => {
        const f = (j + 1) / 3;
        return (
          <line
            key={j}
            x1={x + len * (1 - f)}
            y1={y}
            x2={x + len}
            y2={y}
            stroke={alpha(color, (0.1 + 0.14 * f) * power)}
            strokeWidth={w * (0.5 + 0.5 * f)}
            strokeLinecap="round"
          />
        );
      })}
      <circle cx={x + len} cy={y} r={w * 1.6} fill={alpha(C.text, 0.4 * power)} />
    </g>
  );
  const kClock = pop(frame, fps, clockAt);
  const kFlag = pop(frame, fps, flagAt);
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
        {lanes.map((y, i) => {
          const span = area.width + 700;
          const fastX = ((frame * (30 + i * 4)) % span) - 500;
          const slowX = ((frame * (10 + i * 2) + i * 250) % span) - 300;
          return (
            <g key={i}>
              <line
                x1={0}
                y1={y}
                x2={area.width * draw}
                y2={y}
                stroke={alpha(main, 0.08)}
                strokeWidth={2}
              />
              {streak(`s${i}`, y, slowX, 200, 3, sub, 0.5)}
              {streak(`f${i}`, y, fastX, 380, 5, i % 2 === 0 ? main : sub, 0.6)}
            </g>
          );
        })}
        <line
          x1={0}
          y1={lane.y + 44}
          x2={area.width}
          y2={lane.y + 44}
          stroke={alpha(main, 0.25)}
          strokeWidth={2}
          strokeDasharray="10 12"
          opacity={Math.min(1, kClock)}
        />
      </svg>
      {kClock > 0.01 && (
        <div
          style={{
            position: "absolute",
            left: lane.clockX - 30 - 26 * left,
            top: lane.y - 30,
            opacity: Math.min(1, kClock) * (1 - 0.4 * left),
            // 置いていかれた時計は、くるくる回って小さくなる
            transform: `rotate(${720 * easeOut(left)}deg) scale(${(0.5 + 0.5 * Math.min(1.1, kClock)) * (1 - 0.3 * left)})`,
          }}
        >
          <Icon name="clock" size={60} color={C.muted} strokeWidth={2} />
        </div>
      )}
      {kFlag > 0.01 && (
        <div
          style={{
            position: "absolute",
            left: lane.flagX - 30,
            top: lane.y - 36,
            transformOrigin: "bottom left",
            opacity: Math.min(1, kFlag),
            transform: `rotate(${wave}deg) scale(${0.5 + 0.5 * Math.min(1.1, kFlag)})`,
          }}
        >
          <Icon name="flag" size={64} color={C.green} glow strokeWidth={2} />
        </div>
      )}
      {running && (
        <>
          <svg width={area.width} height={area.height} style={full(area)}>
            {beat.x < 1 && (
              <line
                x1={Math.max(0, rx - 200)}
                y1={lane.y}
                x2={rx - 20}
                y2={lane.y}
                stroke={alpha(C.yellow, 0.5)}
                strokeWidth={6}
                strokeLinecap="round"
              />
            )}
            {beat.hop > 0 && (
              <circle
                cx={end + 40}
                cy={lane.y + 6}
                r={20 + 50 * beat.hop}
                fill="none"
                stroke={alpha(C.yellow, 0.7 * (1 - beat.hop))}
                strokeWidth={3}
              />
            )}
          </svg>
          <div
            style={{
              position: "absolute",
              left: rx - 34,
              top: lane.y - 34 - 46 * beat.hop,
              // ぴたっと止まるとき、つぶれて跳ねる
              transform: `rotate(45deg) scale(${1 + 0.3 * beat.squash}, ${1 - 0.25 * beat.squash})`,
            }}
          >
            <Icon name="rocket" size={68} color={C.yellow} glow strokeWidth={2} />
          </div>
        </>
      )}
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
    return { r, c, t, x: to.x + cellW / 2, y: lerp(top - 380, to.y + cellH / 2, t), land };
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

/** CI: 段が順に並び、緑のチェックが流れ作業で次々に付く。1 つだけ赤が出て、くるっと回って直る。最後の段は喜んで跳ねる */
function Pipeline({ frame, fps, area, items, main, hub }: Ctx) {
  const stages = ["git-branch", "terminal", "check", "package", "rocket"];
  const size = 128;
  const gap = (area.width - 40 - size * stages.length) / (stages.length - 1);
  const x0 = 20;
  const pos = (i: number): Pt => ({ x: x0 + size / 2 + i * (size + gap), y: hub.y });
  const BAD = 2;
  const belt = hub.y + size / 2 + 56;
  return (
    <>
      <svg width={area.width} height={area.height} style={full(area)}>
        {stages.slice(1).map((_, i) => {
          const at = items[i + 1] ?? 0;
          const draw = prog(frame, at - 6, at, easeOut);
          const a = pos(i);
          const b = pos(i + 1);
          return (
            <line
              key={i}
              x1={a.x + size / 2}
              y1={a.y}
              x2={lerp(a.x + size / 2, b.x - size / 2, draw)}
              y2={b.y}
              stroke={alpha(main, 0.5)}
              strokeWidth={4}
              strokeLinecap="round"
            />
          );
        })}
        <line
          x1={0}
          y1={belt}
          x2={area.width}
          y2={belt}
          stroke={alpha(main, 0.3)}
          strokeWidth={3}
          strokeDasharray="14 12"
          strokeDashoffset={-frame * 2}
        />
      </svg>
      {stages.map((icon, i) => {
        const at = items[i] ?? 0;
        const k = pop(frame, fps, at);
        if (k <= 0.01) return null;
        const p = pos(i);
        // 検査が終わるころ (現れてから 8 フレーム後) に、バッジが付く
        const badgeAt = at + 8;
        const bad = i === BAD;
        const fixAt = badgeAt + 26;
        const fixed = bad && frame >= fixAt;
        const badge = pop(frame, fps, fixed ? fixAt : badgeAt);
        const shake = bad && !fixed && frame >= badgeAt ? Math.sin(frame * 1.6) * 6 : 0;
        const spin = bad ? 360 * easeInOut(prog(frame, fixAt, fixAt + 14)) : 0;
        const last = i === stages.length - 1;
        const hop = last ? 22 * hump(prog(frame, badgeAt, badgeAt + 14)) : 0;
        const color = bad && !fixed ? C.red : main;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x - size / 2,
              top: p.y - size / 2 - hop,
              width: size,
              height: size,
              transform: `translateX(${shake}px) scale(${0.5 + 0.5 * Math.min(1.1, k)})`,
              opacity: Math.min(1, k * 1.5),
            }}
          >
            <div
              style={{
                width: size,
                height: size,
                borderRadius: 22,
                boxSizing: "border-box",
                border: `2px solid ${alpha(color, 0.8)}`,
                background: alpha(C.bg, 0.85),
                boxShadow: boxShadowOf(color),
                ...centeredFlex,
              }}
            >
              <Icon name={icon} size={size * 0.5} color={color} strokeWidth={1.8} />
            </div>
            {frame >= badgeAt && badge > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  right: -14,
                  top: -14,
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  background: C.bg,
                  border: `3px solid ${fixed || !bad ? C.green : C.red}`,
                  ...centeredFlex,
                  transform: `scale(${Math.min(1.15, badge)}) rotate(${spin}deg)`,
                }}
              >
                <Icon
                  name={fixed || !bad ? "check" : "x"}
                  size={26}
                  color={fixed || !bad ? C.green : C.red}
                  strokeWidth={3.2}
                />
              </div>
            )}
          </div>
        );
      })}
      {[0, 1, 2].map((j) => {
        const t = frame * 4 + j * (area.width / 3);
        const x = (t % (area.width + 120)) - 60;
        return (
          <div key={j} style={{ position: "absolute", left: x - 18, top: belt - 40, opacity: 0.6 }}>
            <Icon name="package" size={36} color={main} strokeWidth={1.8} />
          </div>
        );
      })}
    </>
  );
}

const centeredFlex: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
const boxShadowOf = (color: string): string => `0 0 22px ${alpha(color, 0.35)}`;

/** AI: 中央の絵が体をゆらし、吹き出しが生まれては消える。吹き出しの中は、入力中の点と小さな絵 */
function Ai({ frame, fps, items, main, hub }: Ctx) {
  const botAt = items[0] ?? 0;
  const bubbleAt = items[1] ?? 0;
  const k = pop(frame, fps, botAt);
  const blink = Math.floor(frame / 54) * 54 + 40;
  const squash =
    frame >= blink && frame < blink + 6 ? 0.18 * Math.sin(((frame - blink) / 6) * Math.PI) : 0;
  const slots = [
    { x: hub.x - 270, y: hub.y - 80 },
    { x: hub.x + 270, y: hub.y - 30 },
    { x: hub.x - 250, y: hub.y + 120 },
    { x: hub.x + 250, y: hub.y + 150 },
  ];
  const kinds = ["zap", "check", "message", "brain"];
  const LIFE = 70;
  return (
    <>
      <HubIcon at={hub} name="bot" color={main} k={k} dy={0} boost={squash} />
      {frame >= bubbleAt &&
        slots.map((slot, i) => {
          // 吹き出しごとに、周期をずらして生まれる
          const t = frame - bubbleAt - i * 17;
          if (t < 0) return null;
          const phase = t % LIFE;
          const born = pop(phase, fps, 0);
          const dying = prog(phase, LIFE - 12, LIFE);
          const typing = phase < 36;
          const w = 150;
          const h = 92;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: slot.x - w / 2,
                top: slot.y - h / 2 - 12 * easeOut(prog(phase, 0, LIFE)),
                width: w,
                height: h,
                opacity: (1 - dying) * Math.min(1, born * 1.6),
                transform: `scale(${(0.4 + 0.6 * Math.min(1.12, born)) * (1 - 0.3 * dying)}) rotate(${Math.sin(t / 7 + i) * 3}deg)`,
              }}
            >
              <div
                style={{
                  width: w,
                  height: h,
                  borderRadius: 26,
                  boxSizing: "border-box",
                  border: `2px solid ${alpha(main, 0.8)}`,
                  background: alpha(C.bg, 0.88),
                  boxShadow: boxShadowOf(main),
                  ...centeredFlex,
                  gap: 10,
                }}
              >
                {typing ? (
                  [0, 1, 2].map((d) => (
                    <div
                      key={d}
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 7,
                        background: main,
                        transform: `translateY(${-8 * Math.max(0, Math.sin(phase / 3 - d))}px)`,
                      }}
                    />
                  ))
                ) : (
                  <Icon
                    name={kinds[(Math.floor(t / LIFE) + i) % kinds.length]!}
                    size={52}
                    color={C.yellow}
                    glow
                    strokeWidth={2}
                  />
                )}
              </div>
              <div
                style={{
                  position: "absolute",
                  bottom: -12,
                  left: slot.x < hub.x ? w - 46 : 24,
                  width: 22,
                  height: 22,
                  background: C.bg,
                  borderRight: `2px solid ${alpha(main, 0.8)}`,
                  borderBottom: `2px solid ${alpha(main, 0.8)}`,
                  transform: "rotate(45deg)",
                }}
              />
            </div>
          );
        })}
    </>
  );
}

const EXPRESSIONS = {
  shield: Shield,
  speed: Speed,
  grid: Grid,
  network: Net,
  pipeline: Pipeline,
  ai: Ai,
  dots: Rings,
} as const;

export function Expression({ pattern, ...ctx }: Ctx & { pattern: BackdropPattern }) {
  const Draw = EXPRESSIONS[pattern];
  return <Draw {...ctx} />;
}
