import type { ReactNode } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import { mechanismSeed, stepActors, stepSubjects } from "../mechanism.js";
import { edgeBend, mechanismLayout, type MechanismLayout } from "../mechanism-layout.js";
import { mechanismTiming, type StepTiming } from "../mechanism-timing.js";
import type { MechVerb, MechanismStep, MechanismVisual } from "../scene.js";
import type { Pt } from "../scene-layout.js";
import { textWidth } from "../subtitle.js";
import { Icon } from "./icons.js";
import { C, GROUP_COLORS, alpha } from "./neon.js";
import { Bloom, CenterText, easeInOut, easeOut, hump, lerp, prog, pulse } from "./scene-parts.js";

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
const TAG_FONT = 22;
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

/** 二次の曲線の制御点。`bend` は、中ほどが線から横にふくらむ量 (px。正で左) */
function controlPoint(a: Pt, b: Pt, bend: number): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: (a.x + b.x) / 2 + (-dy / len) * 2 * bend,
    y: (a.y + b.y) / 2 + (dx / len) * 2 * bend,
  };
}

/** 描く線 (`M a Q c b`) の上の位置。点も札も、この式で線の上を通す */
function curve(a: Pt, b: Pt, t: number, bend: number): Pt {
  const c = controlPoint(a, b, bend);
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  };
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
      : ITEM_COLORS[((seed >>> 3) + itemNames.indexOf(item)) % ITEM_COLORS.length]!;
  const shardColor = (r: number): string => ITEM_COLORS[(seed + r) % ITEM_COLORS.length]!;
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
  /** 円の縁から縁までの、線上の位置 (t は 0〜1)。描く線と同じ曲線の上を通る */
  const along = (a: number, b: number, t: number): Pt => {
    const pa = P[a]!;
    const pb = P[b]!;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    // ラベルは円の下にあるので、下へ向かう端は、ラベルの分も空ける
    const startGap = R * 1.05 + (pb.y > pa.y ? layout.labelHeight : 0);
    const endGap = R * 1.05 + (pa.y > pb.y ? layout.labelHeight : 0);
    const e0 = Math.min(0.4, startGap / len);
    const e1 = Math.min(0.4, endGap / len);
    return curve(pa, pb, lerp(e0, 1 - e1, t), bendOf(a, b));
  };

  const fx = visual.actors.map((_, i) => {
    const f = blankFx();
    // 出るときは、行き過ぎてから戻る (ばねのポップ)
    f.shown = Math.max(0, springAt(frame, fps, timing.actors[i] ?? 0, 8, 190));
    return f;
  });
  const lines: ReactNode[] = [];
  const things: ReactNode[] = [];
  /** 結ぶ線 (端のものが外へ飛んだら、描かない) */
  const linkLines: { a: number; b: number; el: ReactNode }[] = [];
  /** 光る点と尾 (ものの上に重ねる) */
  const dots: ReactNode[] = [];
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
    const c = controlPoint(pa, pb, bendOf(a, b));
    linkLines.push({
      a,
      b,
      el: (
        <path
          key={`l${key}`}
          d={`M ${pa.x} ${pa.y} Q ${c.x} ${c.y} ${pb.x} ${pb.y}`}
          fill="none"
          stroke={alpha(color, 0.3)}
          strokeWidth={2.5}
          pathLength={1}
          strokeDasharray={`${draw} 1`}
        />
      ),
    });
  };

  /** 光る点と尾。形は変えず、線の上を進む (`q` は 0〜1) */
  const dot = (key: string, a: number, b: number, q: number, color: string, o = 1): void => {
    if (q <= 0 || q >= 1) return;
    const pathAt = (t: number): Pt => along(a, b, easeInOut(t));
    const head = pathAt(q);
    const fade = Math.min(1, q * 10, (1 - q) * 10) * o;
    dots.push(...trail(`t${key}`, pathAt, q, color));
    dots.push(
      <circle key={`g${key}`} cx={head.x} cy={head.y} r={30} fill={color} opacity={0.25 * fade} />,
      <circle key={`h${key}`} cx={head.x} cy={head.y} r={11} fill={color} opacity={fade} />,
      <circle key={`c${key}`} cx={head.x} cy={head.y} r={4.5} fill="#fff" opacity={0.9 * fade} />,
    );
  };
  /** 運ぶものの名前の札。線の脇に、手順ごとに 1 回だけ出る (動きは追わない) */
  const tag = (
    key: string,
    a: number,
    b: number,
    label: string | undefined,
    color: string,
    tm: { start: number; end: number },
  ): void => {
    if (label === undefined) return;
    const o = prog(frame, tm.start, tm.start + 6) * (1 - prog(frame, tm.end - 2, tm.end + 10));
    if (o <= 0.01) return;
    const base = along(a, b, 0.5);
    const pa = P[a]!;
    const pb = P[b]!;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    let nx = -(pb.y - pa.y) / len;
    let ny = (pb.x - pa.x) / len;
    // 図の中心から遠ざかる側に出す
    const outward = (base.x - area.width / 2) * nx + (base.y - area.height / 2) * ny;
    if (outward < 0) {
      nx = -nx;
      ny = -ny;
    }
    const w = Math.ceil(monoW(label) * TAG_FONT + 28);
    const at = { x: base.x + nx * (w / 2 + 26), y: base.y + ny * 40 };
    things.push(
      <div
        key={`tag${key}`}
        style={{
          position: "absolute",
          left: at.x - w / 2,
          top: at.y - 19,
          width: w,
          height: 38,
          boxSizing: "border-box",
          borderRadius: 19,
          border: `2px solid ${color}`,
          background: alpha(C.bg, 0.9),
          boxShadow: `0 0 14px ${alpha(color, 0.5)}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: o,
        }}
      >
        <CenterText text={label} size={TAG_FONT} color={color} mono weight={600} />
      </div>,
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
        dot(key, from, to, p, color);
        tag(key, from, to, step.item, color, tm);
        arrive(to, tm.end);
        break;
      }
      case "broadcast":
      case "split": {
        targets.forEach((t, r) => {
          link(from, t, tm.start, color);
          const win = windowOf(p, r, targets.length, 0.45);
          if (from >= 0) {
            dot(`${key}-${r}`, from, t, win, v.verb === "split" ? shardColor(r) : color);
          }
          arrive(t, tm.start + d * windowEnd(r, targets.length, 0.45));
        });
        if (from >= 0 && targets[0] !== undefined) tag(key, from, targets[0], step.item, color, tm);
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
          if (to >= 0) dot(`${key}-${r}`, s, to, win, v.verb === "merge" ? shardColor(r) : color);
          arrive(to, tm.start + d * windowEnd(r, targets.length, 0.45), 0.8);
        });
        if (to >= 0 && targets[0] !== undefined) tag(key, targets[0], to, step.item, color, tm);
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
        // 運ぶ点は、途中で色が変わる (形は変えない)。札の名前も、そのとき変わる
        const before = carried[v.index];
        const mid = prog(p, 0.4, 0.6);
        const fromColor = itemColor(before ?? step.item, color);
        const c = mid < 0.5 ? fromColor : color;
        if (from >= 0 && to >= 0) {
          link(from, to, tm.start, color);
          dot(key, from, to, p, c);
          tag(key, from, to, mid < 0.5 ? (before ?? step.item) : step.item, c, tm);
          if (p > 0.4 && p < 0.62) {
            const at = along(from, to, easeInOut(p));
            dots.push(
              <circle
                key={`tf${key}`}
                cx={at.x}
                cy={at.y}
                r={18 + 40 * hump(prog(p, 0.4, 0.62))}
                fill="none"
                stroke={color}
                strokeWidth={3}
                opacity={0.8 * (1 - prog(p, 0.4, 0.62))}
              />,
            );
          }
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
          // 運んできた点を、相手が弾く: 着くと赤くなり、元と反対の向きへ飛ぶ
          link(from, to, tm.start, C.red);
          const out = unit(sub(P[to]!, P[from]!));
          const hit = 0.5;
          if (p < hit) dot(key, from, to, p / hit, color);
          else if (p < 1) {
            const q = (p - hit) / (1 - hit);
            const end = along(from, to, 1);
            const x = end.x + out.x * 260 * easeOut(q);
            const y = end.y + out.y * 260 * easeOut(q) - 60 * hump(q);
            dots.push(
              <circle
                key={`rj${key}`}
                cx={x}
                cy={y}
                r={30}
                fill={C.red}
                opacity={0.25 * (1 - q)}
              />,
              <circle key={`rk${key}`} cx={x} cy={y} r={11} fill={C.red} opacity={1 - q} />,
            );
          }
          tag(key, from, to, step.item, p < hit ? color : C.red, tm);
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
          dot(key, from, to, p, color);
          tag(key, from, to, step.item, color, tm);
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

  // カメラ: 今の手順のものへ、軽く寄って追う。前の文の続きは、前の文の最後の位置から始まる
  const center: Pt = { x: area.width / 2, y: area.height / 2 };
  let camFrom = center;
  let camTo = center;
  let camK = 1;
  for (const v of vsteps) {
    const ids = stepActors(v.step)
      .map(idx)
      .filter((k) => k >= 0);
    if (ids.length === 0 || frame < v.timing.start - 8) continue;
    camFrom = camTo;
    camTo = centroid(ids.map((k) => P[k]!));
    camK = easeInOut(prog(frame, v.timing.start - 8, v.timing.start + 14));
  }
  const focus = { x: lerp(camFrom.x, camTo.x, camK), y: lerp(camFrom.y, camTo.y, camK) };
  const camScale =
    visual.continued === true ? CAMERA_SCALE : 1 + (CAMERA_SCALE - 1) * easeOut(prog(frame, 0, 40));
  // 寄ったとき、どのものも画面から出ないよう、動かす量を収める (領域の外は、左右に少し・下に少しまで)
  const ext = visual.actors.map((actor, i) => ({
    x0: P[i]!.x - Math.max(R, (textWidth(actor.label) * layout.labelSize) / 2),
    x1: P[i]!.x + Math.max(R, (textWidth(actor.label) * layout.labelSize) / 2),
    y0: P[i]!.y - R - layout.topReserve,
    y1: P[i]!.y + R + layout.labelHeight,
  }));
  const bound = (
    lo: number,
    hi: number,
    want: number,
    size: number,
    slackLo: number,
    slackHi: number,
  ) => {
    // 拡大 (中心基準) のあとの範囲 [lo, hi] が、[-slackLo, size + slackHi] に入る移動量の範囲
    const c = size / 2;
    const min = -slackLo - (c + (lo - c) * camScale);
    const max = size + slackHi - (c + (hi - c) * camScale);
    return min > max ? 0 : Math.min(max, Math.max(min, want));
  };
  const zoomK = (camScale - 1) / (CAMERA_SCALE - 1);
  const camX = bound(
    Math.min(...ext.map((e) => e.x0)),
    Math.max(...ext.map((e) => e.x1)),
    (center.x - focus.x) * CAMERA_FOLLOW * zoomK,
    area.width,
    40,
    40,
  );
  const camY = bound(
    Math.min(...ext.map((e) => e.y0)),
    Math.max(...ext.map((e) => e.y1)),
    (center.y - focus.y) * CAMERA_FOLLOW * zoomK,
    area.height,
    30,
    10,
  );

  return (
    <div style={{ position: "relative", width: area.width, height: area.height }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "50% 50%",
          transform: `translate(${camX}px, ${camY}px) scale(${camScale})`,
        }}
      >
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
          {linkLines.filter(({ a, b }) => fx[a]!.fly < 0.9 && fx[b]!.fly < 0.9).map(({ el }) => el)}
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
            born={timing.actors[i] ?? 0}
          />
        ))}
        <svg
          width={area.width}
          height={area.height}
          style={{ position: "absolute", left: 0, top: 0 }}
        >
          {dots}
        </svg>
        {things}
      </div>
    </div>
  );
}

/** カメラの寄り (拡大率) と、今の手順のものへ寄る割合 */
const CAMERA_SCALE = 1.05;
const CAMERA_FOLLOW = 0.3;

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
  born,
}: {
  actor: MechanismVisual["actors"][number];
  at: Pt;
  color: string;
  fx: Fx;
  layout: MechanismLayout;
  frame: number;
  phase: number;
  fly: Pt | undefined;
  /** 現れるフレーム (場面の先頭から)。前の文の続きなら負 */
  born: number;
}) {
  if (fx.shown <= 0.01 || fx.fly >= 1) return null;
  const R = layout.radius;
  const tint = fx.red > 0.3 ? C.red : fx.merged ? C.green : color;
  const glow = Math.max(fx.glow, fx.frame * 0.6);
  const dir = fly ?? { x: 0, y: -1 };
  const dx = fx.shake + dir.x * 340 * fx.fly;
  const dy = dir.y * 340 * fx.fly;
  const opacity = Math.min(1, fx.shown) * (1 - fx.fly) * (1 - 0.5 * fx.dim);
  const scale = (0.6 + 0.4 * fx.shown) * (1 + 0.07 * fx.beat);
  const labelW = Math.ceil(textWidth(actor.label) * layout.labelSize * 1.04) + 8;
  const ringR = R + 14;
  const circ = 2 * Math.PI * ringR;
  const boxH = Math.min(24, Math.max(12, layout.topReserve / 3.4));
  const boxW = boxH * 1.9;
  const boxes = Math.min(3, fx.boxes);
  const size = 2 * (R + 26);
  // 現れたとき、輪が広がって消える
  const ripple = born >= 0 ? prog(frame, born, born + 28, easeOut) : 1;
  return (
    <div style={{ opacity, transform: `translate(${dx}px, ${dy}px)` }}>
      <Bloom at={at} radius={R * 2.1} color={tint} strength={0.14 + 0.3 * glow + 0.06 * fx.beat} />
      {ripple > 0 && ripple < 1 && (
        <div
          style={{
            position: "absolute",
            left: at.x - R * (1 + 0.9 * ripple),
            top: at.y - R * (1 + 0.9 * ripple),
            width: R * 2 * (1 + 0.9 * ripple),
            height: R * 2 * (1 + 0.9 * ripple),
            borderRadius: "50%",
            boxSizing: "border-box",
            border: `3px solid ${alpha(tint, 0.8 * (1 - ripple))}`,
          }}
        />
      )}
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
