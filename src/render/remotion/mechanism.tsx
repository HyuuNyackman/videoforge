import type { ReactNode } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import { mechanismSeed, stepSubjects } from "../mechanism.js";
import { edgeBend, mechanismLayout, type MechanismLayout } from "../mechanism-layout.js";
import { mechanismTiming, type StepTiming } from "../mechanism-timing.js";
import type { MechVerb, MechanismStep, MechanismVisual } from "../scene.js";
import type { Pt } from "../scene-layout.js";
import { textWidth } from "../subtitle.js";
import { Icon } from "./icons.js";
import { C, GROUP_COLORS, alpha } from "./neon.js";
import { CenterText, easeInOut, easeOut, hump, lerp, pointOn, prog, pulse } from "./scene-parts.js";

// 仕組みの図。登場するもの (actors) を配置し、手順 (steps) の動き (verb) を、文の時刻の中で順に見せる。
// 動きは、決まった語彙の部品だけで描く。前の文の手順は、終わった状態から始まる。

interface Props {
  visual: MechanismVisual;
  area: Rect;
  /** その文の長さ (フレーム) */
  n: number;
}

/** 動きを描くときの 1 つの手順 (`repeat` は、前の手順を 3 回に分けた小さな手順になる) */
interface VStep {
  verb: MechVerb;
  step: MechanismStep;
  timing: StepTiming;
  /** 元の手順の番号 */
  index: number;
  /** 速く回している繰り返しの 1 回か */
  fast: boolean;
}

const REPEATS = 3;
const ITEM_COLORS = [C.cyan, C.violet, C.yellow, C.green, C.magenta] as const;
const CHIP_FONT = 26;
const monoW = (text: string): number =>
  [...text].reduce((w, ch) => w + ((ch.codePointAt(0) ?? 0) < 0x80 ? 0.6 : 1), 0);

/** 手順を、描く単位にする。`repeat` は、前の (繰り返しでない) 手順を速く 3 回 */
function virtualSteps(visual: MechanismVisual, timings: readonly StepTiming[]): VStep[] {
  const out: VStep[] = [];
  visual.steps.forEach((step, index) => {
    const timing = timings[index]!;
    if (step.verb !== "repeat") {
      out.push({ verb: step.verb, step, timing, index, fast: false });
      return;
    }
    let base = index - 1;
    while (base > 0 && visual.steps[base]!.verb === "repeat") base--;
    const target = visual.steps[base]!;
    const part = (timing.end - timing.start) / REPEATS;
    for (let r = 0; r < REPEATS; r++) {
      out.push({
        verb: target.verb,
        step: target,
        timing: {
          ...timing,
          verb: target.verb,
          start: Math.round(timing.start + r * part),
          end: Math.round(timing.start + (r + 1) * part),
        },
        index,
        fast: true,
      });
    }
  });
  return out;
}

const springAt = (frame: number, fps: number, at: number, damping = 12, stiffness = 150) =>
  spring({ frame: frame - at, fps, config: { damping, stiffness, mass: 0.6 } });

/** 運ぶものの小さな札。`label` が無いときは光の玉 */
function ItemChip({
  at,
  label,
  color,
  scale = 1,
  opacity = 1,
  rotate = 0,
}: {
  at: Pt;
  label: string | undefined;
  color: string;
  scale?: number;
  opacity?: number;
  rotate?: number;
}) {
  if (opacity <= 0.01) return null;
  const w = label === undefined ? 30 : Math.ceil(monoW(label) * CHIP_FONT + 34);
  const h = label === undefined ? 30 : 44;
  return (
    <div
      style={{
        position: "absolute",
        left: at.x - w / 2,
        top: at.y - h / 2,
        width: w,
        height: h,
        boxSizing: "border-box",
        borderRadius: h / 2,
        border: `2px solid ${color}`,
        background: label === undefined ? color : alpha(C.bg, 0.92),
        boxShadow: `0 0 20px ${alpha(color, 0.65)}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity,
        transform: `scale(${scale}) rotate(${rotate}deg)`,
      }}
    >
      {label === undefined ? null : (
        <CenterText text={label} size={CHIP_FONT} color={color} mono weight={700} />
      )}
    </div>
  );
}

/** 破片 (分ける・合わせるで飛ぶ小さな四角) */
function Shard({
  at,
  color,
  size = 20,
  opacity = 1,
}: {
  at: Pt;
  color: string;
  size?: number;
  opacity?: number;
}) {
  if (opacity <= 0.01) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: at.x - size / 2,
        top: at.y - size / 2,
        width: size,
        height: size,
        background: color,
        boxShadow: `0 0 16px ${alpha(color, 0.8)}`,
        transform: "rotate(45deg)",
        opacity,
      }}
    />
  );
}

interface Fx {
  /** 出ている度合い (0 で隠れている) */
  shown: number;
  /** 光の強さ (届いた・光らせる) */
  glow: number;
  /** 赤くなる度合い */
  red: number;
  /** 弾かれて飛ぶ度合い (0〜1) と向き */
  fly: number;
  /** 脈打ち (0〜1) */
  beat: number;
  /** 進捗の輪 (0〜1)、無ければ -1 */
  ring: number;
  /** 揺れ (px) */
  shake: number;
  /** 傾き (度) */
  tilt: number;
  /** 積み上がった箱の数と、いちばん上の箱の出る進み */
  boxes: number;
  boxPop: number;
  /** 合わさって緑になった */
  merged: boolean;
  /** 薄くなる (分ける元) */
  dim: number;
  /** 光らせる枠 */
  frame: number;
}

const blankFx = (): Fx => ({
  shown: 1,
  glow: 0,
  red: 0,
  fly: 0,
  beat: 0,
  ring: -1,
  shake: 0,
  tilt: 0,
  boxes: 0,
  boxPop: 1,
  merged: false,
  dim: 0,
  frame: 0,
});

export function MechanismView({ visual, area, n }: Props) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timing = mechanismTiming(visual, n);
  const layout = mechanismLayout(visual.actors, visual.steps, area.width, area.height);
  const seed = mechanismSeed(visual.actors);
  const { positions: P, radius: R } = layout;
  const idx = (id: string | undefined): number =>
    id === undefined ? -1 : visual.actors.findIndex((actor) => actor.id === id);
  const vsteps = virtualSteps(visual, timing.steps).filter((v) => v.timing.phase !== "later");

  // 色: 組は題材ごとにずらした色、組のないものは 1 つずつ別の色。運ぶものは、名前ごとに 1 色
  const actorColor = (i: number): string =>
    GROUP_COLORS[((visual.actors[i]?.group ?? i) + (seed % 4)) % GROUP_COLORS.length]!;
  const itemNames: string[] = [];
  for (const step of visual.steps) {
    if (step.item !== undefined && !itemNames.includes(step.item)) itemNames.push(step.item);
  }
  const itemColor = (item: string | undefined, fallback: string): string =>
    item === undefined
      ? fallback
      : ITEM_COLORS[((seed >> 3) + itemNames.indexOf(item)) % ITEM_COLORS.length]!;
  // 手順の前に運んでいたもの (形が変わる前の名前)
  const carried: (string | undefined)[] = [];
  let last: string | undefined;
  visual.steps.forEach((step, i) => {
    carried[i] = last;
    if (step.item !== undefined) last = step.item;
  });

  const reversePair = (a: number, b: number): boolean =>
    visual.steps.some(
      (s) => s.from !== undefined && s.to !== undefined && idx(s.from) === b && idx(s.to) === a,
    );
  const bendOf = (a: number, b: number): number =>
    edgeBend(
      P[a]!,
      P[b]!,
      P.filter((_, k) => k !== a && k !== b),
      R,
      reversePair(a, b),
    );
  /** 円の縁から縁までの、線上の位置 */
  const along = (a: number, b: number, t: number): Pt => {
    const pa = P[a]!;
    const pb = P[b]!;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    // 縁から縁まで。ラベルは円の下にあるので、下へ向かう端は、ラベルの分も空ける
    const startGap = R * 1.05 + (pb.y > pa.y ? layout.labelHeight : 0);
    const endGap = R * 1.05 + (pa.y > pb.y ? layout.labelHeight : 0);
    const e0 = Math.min(0.4, startGap / len);
    const e1 = Math.min(0.4, endGap / len);
    return pointOn(pa, pb, lerp(e0, 1 - e1, t), bendOf(a, b));
  };

  const fx = visual.actors.map((_, i) => {
    const f = blankFx();
    f.shown = Math.min(1, Math.max(0, springAt(frame, fps, timing.actors[i] ?? 0, 12, 150)));
    return f;
  });
  const lines: ReactNode[] = [];
  const things: ReactNode[] = [];
  /** 弾かれて飛ぶ向き (ものの番号から) */
  const flyDir: Record<number, Pt> = {};
  const arrive = (a: number, at: number, strength = 1, red = false): void => {
    if (a < 0) return;
    const f = fx[a]!;
    const h = hump(prog(frame, at - 2, at + 12)) * strength;
    if (red) f.red = Math.max(f.red, h);
    else f.glow = Math.max(f.glow, h);
  };

  // 線: 手順で結ばれたものの間。手順が始まる直前に引かれる
  const linked = new Set<string>();
  const link = (a: number, b: number, at: number, color: string): void => {
    if (a < 0 || b < 0 || a === b) return;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (linked.has(key)) return;
    linked.add(key);
    const draw = prog(frame, at - 8, at + 4, easeOut);
    if (draw <= 0) return;
    const pa = P[a]!;
    const pb = P[b]!;
    const mid = pointOn(pa, pb, 0.5, bendOf(a, b));
    lines.push(
      <path
        key={`l${key}`}
        d={`M ${pa.x} ${pa.y} Q ${2 * mid.x - (pa.x + pb.x) / 2} ${2 * mid.y - (pa.y + pb.y) / 2} ${pb.x} ${pb.y}`}
        fill="none"
        stroke={alpha(color, 0.3)}
        strokeWidth={2.5}
        pathLength={1}
        strokeDasharray={`${draw} 1`}
      />,
    );
  };

  // 骨組みの線 (配置の型ごと): 中心から各ものへ / 手順に出る順のつながり
  if (layout.kind === "hub" && layout.hub !== undefined) {
    visual.actors.forEach((_, i) => {
      if (i !== layout.hub) link(layout.hub!, i, (timing.actors[i] ?? 0) + 4, actorColor(i));
    });
  }

  for (const v of vsteps) {
    const { step, timing: tm } = v;
    const d = Math.max(1, tm.end - tm.start);
    const p = prog(frame, tm.start, tm.end);
    const from = idx(step.from);
    const to = idx(step.to);
    const targets = (step.targets ?? []).map(idx).filter((k) => k >= 0);
    const base = from >= 0 ? from : (targets[0] ?? to);
    const color = itemColor(step.item, actorColor(Math.max(0, base)));
    const active = frame >= tm.start && frame <= tm.end + 2;
    const key = `${v.index}-${tm.start}`;

    switch (v.verb) {
      case "send": {
        link(from, to, tm.start, color);
        if (from < 0 || to < 0) break;
        const e = easeInOut(p);
        if (p > 0 && p < 1) {
          const at = along(from, to, e);
          lines.push(...trail(`t${key}`, (q) => along(from, to, easeInOut(q)), p, color));
          things.push(
            <ItemChip
              key={key}
              at={at}
              label={step.item}
              color={color}
              opacity={Math.min(1, p * 12, (1 - p) * 12)}
            />,
          );
        }
        arrive(to, tm.end);
        break;
      }
      case "broadcast":
      case "split": {
        targets.forEach((t, r) => {
          link(from, t, tm.start, color);
          const win = windowOf(p, r, targets.length, 0.45);
          if (win > 0 && win < 1 && from >= 0) {
            const at = along(from, t, easeInOut(win));
            if (v.verb === "split") {
              things.push(
                <Shard
                  key={`${key}-${r}`}
                  at={at}
                  color={ITEM_COLORS[(seed + r) % ITEM_COLORS.length]!}
                  opacity={Math.min(1, win * 10, (1 - win) * 10)}
                />,
              );
            } else {
              things.push(
                <ItemChip
                  key={`${key}-${r}`}
                  at={at}
                  label={step.item}
                  color={color}
                  opacity={Math.min(1, win * 10, (1 - win) * 10)}
                  scale={0.9}
                />,
              );
            }
          }
          arrive(t, tm.start + d * windowEnd(r, targets.length, 0.45));
        });
        if (from >= 0 && active) {
          fx[from]!.beat = Math.max(
            fx[from]!.beat,
            hump(prog(frame, tm.start, tm.start + d * 0.5)),
          );
          if (v.verb === "split") fx[from]!.dim = Math.max(fx[from]!.dim, hump(p) * 0.5);
        }
        break;
      }
      case "gather":
      case "merge": {
        targets.forEach((s, r) => {
          link(s, to, tm.start, color);
          const win = windowOf(p, r, targets.length, 0.45);
          if (win > 0 && win < 1 && to >= 0) {
            const at = along(s, to, easeInOut(win));
            const o = Math.min(1, win * 10, (1 - win) * 10);
            things.push(
              v.verb === "merge" ? (
                <Shard
                  key={`${key}-${r}`}
                  at={at}
                  color={ITEM_COLORS[(seed + r) % ITEM_COLORS.length]!}
                  opacity={o}
                />
              ) : (
                <ItemChip
                  key={`${key}-${r}`}
                  at={at}
                  label={step.item}
                  color={color}
                  opacity={o}
                  scale={0.9}
                />
              ),
            );
          }
          arrive(to, tm.start + d * windowEnd(r, targets.length, 0.45), 0.8);
        });
        if (v.verb === "merge" && to >= 0) {
          const k = prog(frame, tm.end - 2, tm.end + 22, easeOut);
          if (k > 0 && k < 1) {
            lines.push(
              <circle
                key={`mr${key}`}
                cx={P[to]!.x}
                cy={P[to]!.y}
                r={R * (1 + 1.5 * k)}
                fill="none"
                stroke={C.green}
                strokeWidth={4}
                opacity={1 - k}
              />,
            );
          }
          if (frame >= tm.end) fx[to]!.merged = true;
          fx[to]!.beat = Math.max(fx[to]!.beat, hump(prog(frame, tm.end - 4, tm.end + 12)));
        }
        break;
      }
      case "process": {
        const subjects = stepSubjects(step).map(idx);
        for (const s of subjects) {
          if (s < 0) continue;
          const f = fx[s]!;
          if (frame >= tm.start && frame <= tm.end + 12) {
            f.ring = p < 1 ? p : 1 - prog(frame, tm.end, tm.end + 12);
            f.beat = Math.max(f.beat, pulse(frame, 10) * (frame <= tm.end ? 1 : 0));
          }
          if (frame >= tm.end) arrive(s, tm.end, 0.9);
        }
        break;
      }
      case "transform": {
        const before = carried[v.index];
        const e = easeInOut(p);
        const mid = prog(p, 0.4, 0.6);
        const fromColor = itemColor(before ?? step.item, color);
        const c = mid < 0.5 ? fromColor : color;
        const label = mid < 0.5 ? (before ?? step.item) : step.item;
        if (from >= 0 && p > 0 && p < 1) {
          const at =
            to >= 0
              ? along(from, to, e)
              : { x: P[from]!.x, y: P[from]!.y - R - layout.topReserve * 0.55 };
          if (to >= 0) link(from, to, tm.start, color);
          const pop = 1 + 0.45 * hump(prog(p, 0.35, 0.65));
          things.push(
            <ItemChip
              key={key}
              at={{ x: at.x + (mid > 0 && mid < 1 ? Math.sin(frame * 3) * 4 : 0), y: at.y }}
              label={label}
              color={c}
              scale={pop}
              rotate={hump(prog(p, 0.35, 0.65)) * 12}
              opacity={Math.min(1, p * 12, (1 - p) * 12)}
            />,
          );
        }
        arrive(to >= 0 ? to : from, tm.end, 0.8);
        break;
      }
      case "compare": {
        const ids = [from, ...targets, to].filter((k, i, a) => k >= 0 && a.indexOf(k) === i);
        if (ids.length < 2) break;
        const wob = frame >= tm.start && frame <= tm.end ? Math.sin(frame * 1.6) * 5 * hump(p) : 0;
        ids.forEach((k, r) => {
          fx[k]!.tilt = wob * (r % 2 === 0 ? 1 : -1);
          fx[k]!.glow = Math.max(fx[k]!.glow, 0.7 * hump(p));
        });
        // 比べるものを、重心の周りの角度の順に、輪になぞる。印は、最初の辺の中ほど
        const mx = ids.reduce((sum, k) => sum + P[k]!.x, 0) / ids.length;
        const my = ids.reduce((sum, k) => sum + P[k]!.y, 0) / ids.length;
        const ring = [...ids].sort(
          (a, b) => Math.atan2(P[a]!.y - my, P[a]!.x - mx) - Math.atan2(P[b]!.y - my, P[b]!.x - mx),
        );
        const guide = prog(frame, tm.start, tm.start + d * 0.3);
        const edges = ring.length === 2 ? 1 : ring.length;
        for (let e = 0; e < edges; e++) {
          const a = P[ring[e]!]!;
          const b = P[ring[(e + 1) % ring.length]!]!;
          lines.push(
            <line
              key={`c${key}-${e}`}
              x1={a.x}
              y1={a.y}
              x2={lerp(a.x, b.x, guide)}
              y2={lerp(a.y, b.y, guide)}
              stroke={alpha(C.yellow, 0.7)}
              strokeWidth={3}
              strokeDasharray="10 8"
              opacity={1 - prog(frame, tm.end + 18, tm.end + 30)}
            />,
          );
        }
        const cx = (P[ring[0]!]!.x + P[ring[1]!]!.x) / 2;
        const cy = (P[ring[0]!]!.y + P[ring[1]!]!.y) / 2;
        const mark = easeOut(prog(frame, tm.start + d * 0.55, tm.end));
        if (mark > 0) {
          things.push(
            <div
              key={`cm${key}`}
              style={{
                position: "absolute",
                left: cx - 34,
                top: cy - 34,
                width: 68,
                height: 68,
                borderRadius: 34,
                boxSizing: "border-box",
                border: `3px solid ${C.yellow}`,
                background: alpha(C.bg, 0.92),
                boxShadow: `0 0 26px ${alpha(C.yellow, 0.6)}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transform: `scale(${0.4 + 0.6 * mark})`,
                opacity: mark * (1 - prog(frame, tm.end + 18, tm.end + 30)),
              }}
            >
              <Icon name="check" size={40} color={C.yellow} glow strokeWidth={3} />
            </div>,
          );
        }
        break;
      }
      case "reject": {
        if (from >= 0 && to >= 0) {
          // 運んできたものを、相手が弾く: 着くと赤くなり、元と反対の向きへ飛ぶ
          link(from, to, tm.start, C.red);
          const out = unit(sub(P[to]!, P[from]!));
          if (p > 0) {
            const hit = 0.5;
            let at: Pt;
            let o = 1;
            if (p < hit) {
              at = along(from, to, easeInOut(p / hit));
            } else {
              const q = (p - hit) / (1 - hit);
              const end = along(from, to, 1);
              at = {
                x: end.x + out.x * 260 * easeOut(q),
                y: end.y + out.y * 260 * easeOut(q) - 60 * hump(q),
              };
              o = 1 - q;
            }
            things.push(
              <ItemChip
                key={key}
                at={at}
                label={step.item}
                color={p < 0.5 ? color : C.red}
                opacity={Math.min(1, p * 12) * o}
                rotate={p > hit ? (p - hit) * 360 : 0}
              />,
            );
          }
          arrive(to, tm.start + d * 0.5, 1, true);
          fx[to]!.shake = Math.max(
            fx[to]!.shake,
            hump(prog(frame, tm.start + d * 0.5, tm.end)) * 7,
          );
        } else {
          // ものそのものが弾かれる: 赤くなって揺れ、中心から外へ飛ぶ
          const subjects = stepSubjects(step).map(idx);
          const center = centroid(P);
          for (const s of subjects) {
            if (s < 0) continue;
            const f = fx[s]!;
            f.red = Math.max(f.red, prog(frame, tm.start, tm.start + d * 0.35));
            f.shake =
              Math.sin(frame * 2.6) * 7 * hump(prog(frame, tm.start, tm.start + d * 0.5)) + f.shake;
            f.fly = Math.max(f.fly, easeInOut(prog(frame, tm.start + d * 0.45, tm.end)));
            flyDir[s] = unit(sub(P[s]!, center));
          }
        }
        break;
      }
      case "store": {
        const s = to >= 0 ? to : from;
        if (s < 0) break;
        if (from >= 0 && to >= 0) {
          link(from, to, tm.start, color);
          if (p > 0 && p < 1) {
            things.push(
              <ItemChip
                key={key}
                at={along(from, to, easeInOut(p))}
                label={step.item}
                color={color}
                opacity={Math.min(1, p * 12, (1 - p) * 12)}
              />,
            );
          }
        }
        const at = to >= 0 && from >= 0 ? tm.end : tm.start + d * 0.6;
        if (frame >= at) {
          fx[s]!.boxes += 1;
          fx[s]!.boxPop = easeOut(prog(frame, at, at + 10));
        }
        arrive(s, at, 0.7);
        break;
      }
      case "highlight": {
        const subjects = stepSubjects(step).map(idx);
        const k =
          Math.min(1, prog(frame, tm.start, tm.start + 6)) *
          (1 - prog(frame, tm.end - 4, tm.end + 8));
        for (const s of subjects) {
          if (s < 0) continue;
          fx[s]!.frame = Math.max(fx[s]!.frame, k);
          fx[s]!.glow = Math.max(fx[s]!.glow, k * 0.8);
        }
        break;
      }
      case "appear":
      case "vanish": {
        for (const s of stepSubjects(step).map(idx)) {
          if (s < 0) continue;
          const f = fx[s]!;
          const k = easeOut(prog(frame, tm.start, tm.start + 12));
          if (v.verb === "appear") {
            f.shown = Math.min(f.shown, k);
            f.glow = Math.max(f.glow, hump(prog(frame, tm.start, tm.start + 16)) * 0.8);
          } else {
            f.shown = Math.min(f.shown, 1 - k);
          }
        }
        break;
      }
      case "repeat":
        break;
    }
  }
  // 手順で「出る」ものは、その手順までは隠れている (あとの文の手順も含む)
  visual.steps.forEach((step, i) => {
    if (step.verb !== "appear") return;
    const tm = timing.steps[i]!;
    for (const s of stepSubjects(step).map(idx)) {
      if (s >= 0 && tm.phase === "later") fx[s]!.shown = 0;
    }
  });

  return (
    <div style={{ position: "relative", width: area.width, height: area.height }}>
      {layout.kind === "layers" && (
        <LayerBands
          layout={layout}
          visual={visual}
          area={area}
          frame={frame}
          timing={timing.actors}
          color={actorColor}
        />
      )}
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {lines}
      </svg>
      {visual.actors.map((actor, i) => (
        <ActorView
          key={actor.id}
          actor={actor}
          at={P[i]!}
          color={actorColor(i)}
          fx={fx[i]!}
          layout={layout}
          frame={frame}
          phase={i * 9}
          fly={flyDir[i]}
        />
      ))}
      {things}
    </div>
  );
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const unit = (v: Pt): Pt => {
  const len = Math.hypot(v.x, v.y);
  return len < 1e-6 ? { x: 0, y: -1 } : { x: v.x / len, y: v.y / len };
};
const centroid = (points: readonly Pt[]): Pt => ({
  x: points.reduce((s, p) => s + p.x, 0) / Math.max(1, points.length),
  y: points.reduce((s, p) => s + p.y, 0) / Math.max(1, points.length),
});

/**
 * 複数の運ぶものを順に出すときの、`r` 番目の進み (0〜1)。全体の進み `p` の中で、
 * 互いに少しずつずらす (`overlap` は、1 つが全体の中で占める割合)。
 */
function windowOf(p: number, r: number, count: number, overlap: number): number {
  const span = Math.min(1, overlap + (1 - overlap) / Math.max(1, count));
  const shift = count <= 1 ? 0 : (1 - span) * (r / (count - 1));
  return Math.min(1, Math.max(0, (p - shift) / span));
}

/** `windowOf` の `r` 番目が終わる、全体の中の位置 (0〜1) */
function windowEnd(r: number, count: number, overlap: number): number {
  const span = Math.min(1, overlap + (1 - overlap) / Math.max(1, count));
  return count <= 1 ? span : (1 - span) * (r / (count - 1)) + span;
}

/** 運ぶものの尾 (小さな光の粒が、後ろに並ぶ) */
function trail(key: string, pathAt: (q: number) => Pt, p: number, color: string): ReactNode[] {
  return [1, 2, 3, 4, 5].map((k) => {
    const q = p - k * 0.035;
    if (q <= 0) return null;
    const pt = pathAt(q);
    const fade = 1 - k / 6;
    return (
      <circle
        key={`${key}-${k}`}
        cx={pt.x}
        cy={pt.y}
        r={9 * fade + 2}
        fill={color}
        opacity={0.45 * fade}
      />
    );
  });
}

/** 上下の層の、組ごとの薄い帯 */
function LayerBands({
  layout,
  visual,
  area,
  frame,
  timing,
  color,
}: {
  layout: MechanismLayout;
  visual: MechanismVisual;
  area: Rect;
  frame: number;
  timing: readonly number[];
  color: (i: number) => string;
}) {
  const keys = [...new Set(visual.actors.map((actor) => actor.group ?? -1))].sort((a, b) => a - b);
  return (
    <svg width={area.width} height={area.height} style={{ position: "absolute", left: 0, top: 0 }}>
      {keys.map((key) => {
        const members = visual.actors.flatMap((actor, i) =>
          (actor.group ?? -1) === key ? [i] : [],
        );
        const first = members[0]!;
        const y = layout.positions[first]!.y;
        const top = y - layout.radius - layout.topReserve * 0.6;
        const bottom = y + layout.radius + layout.labelHeight + 4;
        const k = prog(frame, (timing[first] ?? 0) - 2, (timing[first] ?? 0) + 12, easeOut);
        return (
          <rect
            key={key}
            x={6}
            y={top}
            width={area.width - 12}
            height={bottom - top}
            rx={26}
            fill={alpha(color(first), 0.05)}
            stroke={alpha(color(first), 0.3)}
            strokeWidth={2}
            strokeDasharray="12 10"
            opacity={k}
          />
        );
      })}
    </svg>
  );
}

function ActorView({
  actor,
  at,
  color,
  fx,
  layout,
  frame,
  phase,
  fly,
}: {
  actor: MechanismVisual["actors"][number];
  at: Pt;
  color: string;
  fx: Fx;
  layout: MechanismLayout;
  frame: number;
  phase: number;
  fly: Pt | undefined;
}) {
  if (fx.shown <= 0.01 || fx.fly >= 1) return null;
  const R = layout.radius;
  const tint = fx.red > 0.3 ? C.red : fx.merged ? C.green : color;
  const glow = Math.max(fx.glow, fx.frame * 0.6);
  const dir = fly ?? { x: 0, y: -1 };
  const dx = fx.shake + dir.x * 340 * fx.fly;
  const dy = dir.y * 340 * fx.fly;
  const opacity = fx.shown * (1 - fx.fly) * (1 - 0.5 * fx.dim);
  const scale = (0.6 + 0.4 * fx.shown) * (1 + 0.07 * fx.beat);
  const labelW = Math.ceil(textWidth(actor.label) * layout.labelSize * 1.04) + 8;
  const ringR = R + 14;
  const circ = 2 * Math.PI * ringR;
  const boxH = Math.min(24, Math.max(12, layout.topReserve / 3.4));
  const boxW = boxH * 1.9;
  const boxes = Math.min(3, fx.boxes);
  const size = 2 * (R + 26);
  return (
    <div style={{ opacity, transform: `translate(${dx}px, ${dy}px)` }}>
      <div
        style={{
          position: "absolute",
          left: at.x - R,
          top: at.y - R,
          width: R * 2,
          height: R * 2,
          transform: `scale(${scale}) rotate(${fx.tilt}deg)`,
          borderRadius: R,
          boxSizing: "border-box",
          border: `3px solid ${alpha(tint, 0.65 + 0.35 * glow)}`,
          background: alpha(C.bg, 0.88),
          boxShadow: `0 0 ${22 + 40 * glow + 6 * pulse(frame, 50, phase)}px ${alpha(tint, 0.45 + 0.2 * glow)}, inset 0 0 18px ${alpha(tint, 0.22)}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={actor.icon} size={layout.iconSize} color={tint} glow strokeWidth={1.7} />
      </div>
      <div
        style={{
          position: "absolute",
          left: at.x - labelW / 2,
          top: at.y + R + 6,
          width: labelW,
          height: layout.labelSize * 1.5,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          // 線が字にかからないよう、背景色の帯を敷く
          background: alpha(C.bg, 0.85),
          borderRadius: 8,
        }}
      >
        <CenterText text={actor.label} size={layout.labelSize} color={C.text} />
      </div>
      {fx.ring >= 0 && (
        <svg
          width={R * 2 + 60}
          height={R * 2 + 60}
          style={{ position: "absolute", left: at.x - R - 30, top: at.y - R - 30 }}
        >
          <circle
            cx={R + 30}
            cy={R + 30}
            r={ringR}
            fill="none"
            stroke={alpha(C.muted, 0.25)}
            strokeWidth={6}
          />
          <circle
            cx={R + 30}
            cy={R + 30}
            r={ringR}
            fill="none"
            stroke={fx.ring >= 1 ? C.green : C.yellow}
            strokeWidth={6}
            strokeLinecap="round"
            strokeDasharray={`${circ * Math.min(1, fx.ring)} ${circ}`}
            transform={`rotate(-90 ${R + 30} ${R + 30})`}
          />
        </svg>
      )}
      {fx.frame > 0.02 && (
        <div
          style={{
            position: "absolute",
            left: at.x - size / 2,
            top: at.y - size / 2,
            width: size,
            height: size,
            boxSizing: "border-box",
            border: `4px solid ${alpha(C.yellow, 0.9 * fx.frame)}`,
            borderRadius: 22,
            boxShadow: `0 0 28px ${alpha(C.yellow, 0.55 * fx.frame)}`,
            transform: `scale(${1.1 - 0.1 * fx.frame})`,
          }}
        />
      )}
      {boxes > 0 &&
        Array.from({ length: boxes }, (_, b) => {
          const top = b === boxes - 1;
          const pop = top ? fx.boxPop : 1;
          return (
            <div
              key={b}
              style={{
                position: "absolute",
                left: at.x - boxW / 2,
                top: at.y - R - 6 - (b + 1) * (boxH + 4) - (1 - pop) * 24,
                width: boxW,
                height: boxH,
                borderRadius: 5,
                boxSizing: "border-box",
                border: `2px solid ${tint}`,
                background: alpha(tint, 0.35),
                boxShadow: `0 0 12px ${alpha(tint, 0.5)}`,
                opacity: pop,
              }}
            />
          );
        })}
      {fx.red > 0.3 && fx.fly < 0.3 && (
        <div style={{ position: "absolute", left: at.x - R, top: at.y - R, opacity: fx.red }}>
          <Icon name="x" size={R * 2} color={C.red} glow strokeWidth={2.6} />
        </div>
      )}
    </div>
  );
}
