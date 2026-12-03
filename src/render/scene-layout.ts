import type { Rect } from "./layout.js";

// 場面の図の配置 (純粋な計算)。領域 `area` の左上を (0, 0) とした座標で返し、すべて領域の中に収める。

export interface Pt {
  x: number;
  y: number;
}

// ---- つかみ ----

export interface HookLayout {
  /** 全体の縮み具合 (1 で基準の大きさ)。字や絵の大きさに掛ける */
  scale: number;
  removed: Rect[];
  /** 古いものから新しいものへの矢印の位置 (中心) */
  arrow: Pt | null;
  lit: Rect[];
  title: Rect | null;
}

const HOOK = {
  removedH: 210,
  arrowH: 64,
  litH: 176,
  litGap: 22,
  titleH: 280,
  gap: 34,
  tileGap: 24,
};

export function hookLayout(
  width: number,
  height: number,
  removedCount: number,
  litCount: number,
  hasTitle: boolean,
): HookLayout {
  const litRows = Math.ceil(litCount / 2);
  const litBlock = litRows * HOOK.litH + Math.max(0, litRows - 1) * HOOK.litGap;
  const removedBlock = removedCount > 0 ? HOOK.removedH + HOOK.arrowH + HOOK.gap : 0;

  // 題があるときは、題を領域の真ん中に大きく置き、上に古いもの、下に新しいものを置く
  let scale: number;
  if (hasTitle) {
    const half = height / 2;
    const above = removedBlock > 0 ? removedBlock + HOOK.gap : 0;
    scale = Math.min(
      1,
      half / (HOOK.titleH / 2 + above + 1),
      half / (HOOK.titleH / 2 + HOOK.gap + litBlock),
    );
  } else {
    const parts = [...(removedCount > 0 ? [HOOK.removedH, HOOK.arrowH] : []), litBlock];
    const natural = parts.reduce((x, y) => x + y, 0) + HOOK.gap * parts.length;
    scale = Math.min(1, height / natural);
  }
  const k = (v: number) => v * scale;

  const title: Rect | null = hasTitle
    ? { x: 0, y: (height - k(HOOK.titleH)) / 2, width, height: k(HOOK.titleH) }
    : null;
  let y = hasTitle
    ? (title?.y ?? 0) - k(HOOK.gap) - k(removedBlock - HOOK.gap)
    : (height - (k(removedBlock) + litBlock * scale)) / 2;

  const removed: Rect[] = [];
  let arrow: Pt | null = null;
  if (removedCount > 0) {
    const tileW = Math.min(300, (width - HOOK.tileGap * (removedCount - 1)) / removedCount);
    const total = tileW * removedCount + HOOK.tileGap * (removedCount - 1);
    for (let i = 0; i < removedCount; i++) {
      removed.push({
        x: (width - total) / 2 + i * (tileW + HOOK.tileGap),
        y,
        width: tileW,
        height: k(HOOK.removedH),
      });
    }
    y += k(HOOK.removedH) + k(HOOK.gap);
    arrow = { x: width / 2, y: y + k(HOOK.arrowH) / 2 };
    y += k(HOOK.arrowH) + k(HOOK.gap);
  }
  if (title !== null) y = title.y + title.height + k(HOOK.gap);

  const lit: Rect[] = [];
  const cols = litCount === 1 ? 1 : 2;
  const tileW = cols === 1 ? Math.min(width, 560) : (width - HOOK.tileGap) / 2;
  for (let i = 0; i < litCount; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    // 最後の行が 1 つだけのときは、中央に置く
    const inLast = row === litRows - 1 ? litCount - row * cols : cols;
    const rowW = tileW * inLast + HOOK.tileGap * (inLast - 1);
    lit.push({
      x: (width - rowW) / 2 + col * (tileW + HOOK.tileGap),
      y: y + row * (k(HOOK.litH) + k(HOOK.litGap)),
      width: tileW,
      height: k(HOOK.litH),
    });
  }
  return { scale, removed, arrow, lit, title };
}

// ---- つながりと通信 ----

export interface NetworkLayout {
  /** 節点の中心 (0 番目が中央)。絵の大きさは `iconSize`、ラベルは絵の下 */
  nodes: Pt[];
  iconSize: number;
  /** 節点の枠の半径 */
  radius: number;
  /** 周りの節点の外側に取る、ラベルの高さ */
  labelHeight: number;
}

/**
 * 中央を領域の中央に置き、周りを楕円の上に等間隔に並べる (最初は真上)。
 * 楕円は、ラベルを含めた節点が領域からはみ出さない大きさにする。
 */
export function networkLayout(
  width: number,
  height: number,
  count: number,
  labelWidth: number,
  fontSize: number,
): NetworkLayout {
  const iconSize = count <= 4 ? 96 : 84;
  const radius = Math.round(iconSize * 0.85);
  const labelHeight = Math.round(fontSize * 1.5) + 8;
  const halfW = Math.max(radius, labelWidth / 2);
  const rx = Math.max(0, width / 2 - halfW);
  const ry = Math.max(0, height / 2 - radius - labelHeight);
  const nodes: Pt[] = [{ x: width / 2, y: height / 2 }];
  const outer = count - 1;
  for (let k = 0; k < outer; k++) {
    const angle = -Math.PI / 2 + (k * 2 * Math.PI) / Math.max(1, outer);
    nodes.push({
      x: width / 2 + Math.cos(angle) * rx,
      y: height / 2 + Math.sin(angle) * ry - labelHeight / 2,
    });
  }
  return { nodes, iconSize, radius, labelHeight };
}

// ---- 締め ----

/** 締めの引きの、小さな節点の位置 (領域の周りの楕円の上)。 */
export function outroRing(width: number, height: number, count: number): Pt[] {
  const rx = width * 0.42;
  const ry = height * 0.4;
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return { x: width / 2 + Math.cos(angle) * rx, y: height / 2 + Math.sin(angle) * ry };
  });
}

/** 文字のチップを、行ごとに中央にそろえて並べる。幅 `widths` のチップが、行の幅 `maxWidth` に収まるよう折り返す */
export function wrapChips(
  widths: readonly number[],
  maxWidth: number,
  gap: number,
): { row: number; x: number }[] {
  const rows: number[][] = [[]];
  let used = 0;
  widths.forEach((w, i) => {
    const row = rows[rows.length - 1]!;
    const next = used === 0 ? w : used + gap + w;
    if (next > maxWidth && row.length > 0) {
      rows.push([i]);
      used = w;
    } else {
      row.push(i);
      used = next;
    }
  });
  const out: { row: number; x: number }[] = new Array(widths.length);
  rows.forEach((indexes, r) => {
    const total = indexes.reduce((s, i) => s + widths[i]!, 0) + gap * (indexes.length - 1);
    let x = (maxWidth - total) / 2;
    for (const i of indexes) {
      out[i] = { row: r, x };
      x += widths[i]! + gap;
    }
  });
  return out;
}
