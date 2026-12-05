import { mechanismSeed, stepActors } from "./mechanism.js";
import type { MechanismActor, MechanismStep } from "./scene.js";
import type { Pt } from "./scene-layout.js";
import { textWidth } from "./subtitle.js";

// 仕組みの図の配置 (純粋な計算)。ものの数・組・手順の関係 (誰が中心か) から、配置を 3 通りから選ぶ。
// 座標は領域の左上を (0, 0) とし、ものの円とラベルは領域の中に収める。

/** 中心 + 周り / 流れ (縦 1 本か Z) / 上下の層 */
export type MechanismLayoutKind = "hub" | "flow" | "layers";

export interface MechanismLayout {
  kind: MechanismLayoutKind;
  /** ものの中心。`actors` と同じ順 */
  positions: Pt[];
  /** 円の半径と、中の絵の大きさ */
  radius: number;
  iconSize: number;
  /** ラベルの字の大きさと、行の高さ */
  labelSize: number;
  labelHeight: number;
  /** 円の上に取る、積み上がる箱・進捗の輪のための高さ */
  topReserve: number;
  /** 中心の配置のときの、中心のものの番号 */
  hub?: number;
}

/** 円の半径の上限。ものが少ないほど大きくする */
const RADIUS_MAX = 104;
const LABEL_MAX = 32;
const LABEL_MIN = 22;
/** 中心とみなす、手順の中での割合の下限 */
export const HUB_SHARE_MIN = 0.8;
const HUB_ACTORS_MIN = 4;
/** 流れの配置で、縦 1 本に並べる数の上限と、その間隔の上限 (px) */
const COLUMN_MAX = 4;
const COLUMN_GAP_MAX = 330;
const Z_GAP_MAX = 400;

/** ものの間で運ぶ動き (処理・比べる・光らせるなど、ものの中で完結する動きは含めない) */
const TRANSFER_VERBS: ReadonlySet<string> = new Set([
  "send",
  "broadcast",
  "gather",
  "transform",
  "split",
  "merge",
  "reject",
  "store",
]);

/** ものの間で運ぶ手順のうち、各ものが出る割合 */
function linkShares(actors: readonly MechanismActor[], steps: readonly MechanismStep[]): number[] {
  const links = steps
    .filter((step) => TRANSFER_VERBS.has(step.verb))
    .map(stepActors)
    .filter((ids) => ids.length >= 2);
  return actors.map((actor) =>
    links.length === 0 ? 0 : links.filter((ids) => ids.includes(actor.id)).length / links.length,
  );
}

/**
 * 配置の型を決める。
 * - 1 つのものが、つながりを持つ手順のほとんど (8 割以上) に出て、ものが 4 つ以上で、
 *   ほかのものが同じ組 (または組なし): 中心 + 周り
 * - 組 (`group`) が 2 種類以上: 上下の層 (組ごとに 1 段)
 * - それ以外: 流れ (上から下の縦 1 本。5 つ以上は Z)
 */
export function chooseMechanismLayout(
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
): { kind: MechanismLayoutKind; hub?: number } {
  const shares = linkShares(actors, steps);
  const best = Math.max(0, ...shares);
  const center = shares.indexOf(best);
  // 周りが同じ仲間 (組が 1 種類以下) のときだけ、中心 + 周りにする。組が分かれているときは層にする
  const others = new Set(actors.filter((_, i) => i !== center).map((actor) => actor.group ?? -1));
  if (actors.length >= HUB_ACTORS_MIN && best >= HUB_SHARE_MIN && others.size <= 1) {
    return { kind: "hub", hub: center };
  }
  const groups = new Set(actors.map((actor) => actor.group ?? -1));
  if (groups.size >= 2) return { kind: "layers" };
  return { kind: "flow" };
}

/** 手順に出てくる順にものを並べる (出てこないものは、元の順で後ろ) */
function appearanceOrder(
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
): number[] {
  const seen: string[] = [];
  for (const step of steps)
    for (const id of stepActors(step)) if (!seen.includes(id)) seen.push(id);
  const index = (id: string) => actors.findIndex((actor) => actor.id === id);
  const order = seen.map(index).filter((i) => i >= 0);
  actors.forEach((_, i) => {
    if (!order.includes(i)) order.push(i);
  });
  return order;
}

interface Margins {
  x: number;
  top: number;
  bottom: number;
}

/** 半径 `r` のときに、ものの中心が取れる範囲 */
function margins(r: number, labelW: number, labelHeight: number, topReserve: number): Margins {
  return {
    x: Math.max(r, labelW / 2) + 8,
    top: r + topReserve + 4,
    bottom: r + labelHeight + 8,
  };
}

/** 中心の位置の並べ方 (半径に依存する余白を受けて、座標を返す) */
type Placer = (m: Margins) => Pt[];

function placers(
  kind: MechanismLayoutKind,
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
  width: number,
  height: number,
  hub: number | undefined,
  seed: number,
): Placer {
  const n = actors.length;
  const span = (m: Margins) => ({
    x0: m.x,
    x1: width - m.x,
    y0: m.top,
    y1: height - m.bottom,
  });

  if (kind === "hub") {
    const center = hub ?? 0;
    // 始めの角度は、題材ごとに少しだけずらす (±12 度)
    const jitter = (((seed % 25) - 12) * Math.PI) / 180;
    return (m) => {
      const { x0, x1, y0, y1 } = span(m);
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const outer = n - 1;
      const out: Pt[] = new Array<Pt>(n);
      out[center] = { x: cx, y: cy };
      let k = 0;
      for (let i = 0; i < n; i++) {
        if (i === center) continue;
        const angle = -Math.PI / 2 + jitter + (k * 2 * Math.PI) / outer;
        out[i] = {
          x: cx + Math.cos(angle) * ((x1 - x0) / 2),
          y: cy + Math.sin(angle) * ((y1 - y0) / 2),
        };
        k++;
      }
      return out;
    };
  }

  if (kind === "layers") {
    const keys = [...new Set(actors.map((actor) => actor.group ?? -1))].sort((a, b) => a - b);
    return (m) => {
      const { x0, x1, y0, y1 } = span(m);
      const rows = keys.length;
      const out: Pt[] = new Array<Pt>(n);
      keys.forEach((key, r) => {
        const members = actors.flatMap((actor, i) => ((actor.group ?? -1) === key ? [i] : []));
        const y = rows === 1 ? (y0 + y1) / 2 : y0 + ((y1 - y0) * r) / (rows - 1);
        members.forEach((i, j) => {
          out[i] = { x: x0 + ((x1 - x0) * (j + 0.5)) / members.length, y };
        });
      });
      return out;
    };
  }

  // flow: 縦の画面は、上から下の縦 1 本が基本 (4 つまで)。5 つ以上は Z (左→右、次の段の左へ斜めに戻る)
  const order = appearanceOrder(actors, steps);
  return (m) => {
    const { x0, x1, y0, y1 } = span(m);
    const out: Pt[] = new Array<Pt>(n);
    const cx = (x0 + x1) / 2;
    if (n <= COLUMN_MAX) {
      // 間隔は広げすぎず、上下の中央にまとめる
      const gap = Math.min(COLUMN_GAP_MAX, n === 1 ? 0 : (y1 - y0) / (n - 1));
      const top = (y0 + y1) / 2 - (gap * (n - 1)) / 2;
      order.forEach((i, k) => {
        out[i] = { x: cx, y: top + gap * k };
      });
      return out;
    }
    const rows = Math.ceil(n / 2);
    const gap = Math.min(Z_GAP_MAX, (y1 - y0) / (rows - 1));
    const top = (y0 + y1) / 2 - (gap * (rows - 1)) / 2;
    order.forEach((i, k) => {
      const col = k % 2;
      out[i] = {
        x: x0 + (x1 - x0) * (col === 0 ? 0.24 : 0.76),
        y: top + gap * Math.floor(k / 2),
      };
    });
    return out;
  };
}

/** 中心どうしのいちばん近い距離 */
function minDistance(points: readonly Pt[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      best = Math.min(best, Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y));
    }
  }
  return best;
}

/**
 * 領域 `width`×`height` に、ものを置く。円の半径は、いちばん近いもの同士が重ならない大きさに縮める。
 * ラベルの字は、いちばん長いラベルが、隣との間隔に収まる大きさにする。
 */
export function mechanismLayout(
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
  width: number,
  height: number,
): MechanismLayout {
  const { kind, hub } = chooseMechanismLayout(actors, steps);
  const seed = mechanismSeed(actors);
  const place = placers(kind, actors, steps, width, height, hub, seed);
  const labelEm = Math.max(1, ...actors.map((actor) => textWidth(actor.label) * 1.04));

  const build = (r: number, labelSize: number) => {
    const labelHeight = Math.round(labelSize * 1.5) + 6;
    const topReserve = Math.round(r * 0.75);
    return {
      labelHeight,
      topReserve,
      positions: place(margins(r, labelEm * labelSize, labelHeight, topReserve)),
    };
  };

  // 字の大きさは、ものの数が多いほど小さく。半径は、近いもの同士の間隔に収める
  let labelSize = LABEL_MAX;
  let r = RADIUS_MAX;
  let laid = build(r, labelSize);
  for (let pass = 0; pass < 3; pass++) {
    const gap = minDistance(laid.positions);
    const nextR = Math.min(RADIUS_MAX, Math.max(36, Math.floor(gap * 0.36)));
    // ラベルの幅も、近いもの同士の間隔の 9 割までにする (同じ高さに並ぶときの重なりを防ぐ)
    const nextLabel = Math.max(LABEL_MIN, Math.min(LABEL_MAX, Math.floor((gap * 0.92) / labelEm)));
    if (nextR === r && nextLabel === labelSize) break;
    r = nextR;
    labelSize = nextLabel;
    laid = build(r, labelSize);
  }
  return {
    kind,
    positions: laid.positions,
    radius: r,
    iconSize: Math.round(r * 1.1),
    labelSize,
    labelHeight: laid.labelHeight,
    topReserve: laid.topReserve,
    ...(hub === undefined ? {} : { hub }),
  };
}

/**
 * 2 つのものを結ぶ線の曲がり (px、正で左)。間に別のものが近くにあるときは、避けて曲げる。
 * 逆向きの線が同じ 2 つの間にあるとき (`reverse`) は、重ならないように少し曲げる。
 */
export function edgeBend(
  a: Pt,
  b: Pt,
  others: readonly Pt[],
  radius: number,
  reverse = false,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let bend = reverse ? 26 : 0;
  for (const o of others) {
    // 線分への射影と、その距離
    const t = ((o.x - a.x) * dx + (o.y - a.y) * dy) / (len * len);
    if (t <= 0.05 || t >= 0.95) continue;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = Math.hypot(o.x - px, o.y - py);
    if (dist < radius * 1.5) {
      // 左右どちらに o があるか (外積の符号)。反対側へ曲げる
      const side = dx * (o.y - a.y) - dy * (o.x - a.x) > 0 ? -1 : 1;
      bend = side * (radius * 1.5 + 20);
      break;
    }
  }
  return bend;
}

/** ものの円とラベルが占める範囲 (領域の左上が原点)。`actors` と同じ順 */
export function actorExtents(
  layout: MechanismLayout,
  actors: readonly MechanismActor[],
): { x0: number; x1: number; y0: number; y1: number }[] {
  return actors.map((actor, i) => {
    const p = layout.positions[i]!;
    const half = Math.max(layout.radius, (textWidth(actor.label) * layout.labelSize) / 2);
    return {
      x0: p.x - half,
      x1: p.x + half,
      y0: p.y - layout.radius - layout.topReserve,
      y1: p.y + layout.radius + layout.labelHeight,
    };
  });
}
