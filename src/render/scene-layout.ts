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

// ---- 比べる ----

export interface VersusLayout {
  /** 全体の縮み具合 (1 で基準の大きさ) */
  scale: number;
  /** 左右の見出しの枠 */
  head: { left: Rect; right: Rect };
  /** 項目の行。名前の帯 (`label`) と、左右の値の枠 */
  rows: { label: Rect; left: Rect; right: Rect }[];
}

const VERSUS = { headH: 190, labelH: 48, cellH: 108, rowGap: 22, gap: 26, headGap: 30 };

/** 左右に 2 列を並べ、上に見出し、下に行を積む。領域が低ければ、縮める */
export function versusLayout(width: number, height: number, rowCount: number): VersusLayout {
  const natural =
    VERSUS.headH +
    VERSUS.headGap +
    rowCount * (VERSUS.labelH + VERSUS.cellH) +
    Math.max(0, rowCount - 1) * VERSUS.rowGap;
  const scale = Math.min(1, height / natural);
  const k = (v: number) => v * scale;
  const colW = (width - VERSUS.gap) / 2;
  const top = (height - k(natural)) / 2;
  const leftX = 0;
  const rightX = colW + VERSUS.gap;
  const head = {
    left: { x: leftX, y: top, width: colW, height: k(VERSUS.headH) },
    right: { x: rightX, y: top, width: colW, height: k(VERSUS.headH) },
  };
  const rows = Array.from({ length: rowCount }, (_, i) => {
    const y =
      top + k(VERSUS.headH + VERSUS.headGap) + i * k(VERSUS.labelH + VERSUS.cellH + VERSUS.rowGap);
    const cellY = y + k(VERSUS.labelH);
    return {
      label: { x: 0, y, width, height: k(VERSUS.labelH) },
      left: { x: leftX, y: cellY, width: colW, height: k(VERSUS.cellH) },
      right: { x: rightX, y: cellY, width: colW, height: k(VERSUS.cellH) },
    };
  });
  return { scale, head, rows };
}

// ---- 手順 ----

export interface ProcedureLayout {
  /** 横に並べるか (領域が横長のとき)。縦に並べるときは上から下へ */
  horizontal: boolean;
  /** 段の枠 */
  cards: Rect[];
  /** 矢印 (段 i の端から段 i+1 の端へ) */
  arrows: { from: Pt; to: Pt }[];
  /** 段の中の絵の大きさと、ラベルの字の上限 */
  iconSize: number;
  labelSize: number;
}

const PROCEDURE = { cardH: 150, cardW: 700, arrowMin: 44 };

/**
 * 段を 1 列に並べる。領域が横長 (幅が高さの 1.25 倍以上) なら横へ、そうでなければ縦へ。
 * 縦で `zigzag` なら、段を交互に左右へ振る。矢印は、段の端どうしを結ぶ。
 */
export function procedureLayout(
  width: number,
  height: number,
  count: number,
  zigzag: boolean,
): ProcedureLayout {
  const horizontal = width >= height * 1.25;
  if (horizontal) {
    const gap = Math.max(PROCEDURE.arrowMin, width * 0.04);
    const cardW = (width - gap * (count - 1)) / count;
    const cardH = Math.min(height * 0.7, 300);
    const y = (height - cardH) / 2;
    const cards = Array.from({ length: count }, (_, i) => ({
      x: i * (cardW + gap),
      y,
      width: cardW,
      height: cardH,
    }));
    const arrows = cards.slice(1).map((card, i) => ({
      from: { x: cards[i]!.x + cardW + 6, y: y + cardH / 2 },
      to: { x: card.x - 6, y: y + cardH / 2 },
    }));
    return { horizontal, cards, arrows, iconSize: Math.round(cardH * 0.34), labelSize: 36 };
  }
  const cardW = Math.min(width * (zigzag ? 0.78 : 0.9), PROCEDURE.cardW);
  const arrowGap = clampNum(
    (height - count * PROCEDURE.cardH) / Math.max(1, count - 1),
    PROCEDURE.arrowMin,
    90,
  );
  const cardH = Math.min(PROCEDURE.cardH, (height - arrowGap * (count - 1)) / count);
  const total = cardH * count + arrowGap * (count - 1);
  const top = (height - total) / 2;
  const swing = zigzag ? (width - cardW) / 2 : 0;
  const cards = Array.from({ length: count }, (_, i) => ({
    x: (width - cardW) / 2 + (i % 2 === 0 ? -swing : swing),
    y: top + i * (cardH + arrowGap),
    width: cardW,
    height: cardH,
  }));
  const arrows = cards.slice(1).map((card, i) => {
    const prev = cards[i]!;
    return {
      from: { x: prev.x + prev.width / 2, y: prev.y + prev.height + 6 },
      to: { x: card.x + card.width / 2, y: card.y - 6 },
    };
  });
  return { horizontal, cards, arrows, iconSize: Math.round(cardH * 0.52), labelSize: 44 };
}

const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// ---- 警告 ----

export interface WarningLayout {
  scale: number;
  banner: Rect;
  rows: Rect[];
}

const WARNING = { bannerH: 170, rowH: 142, gap: 26, bannerGap: 40, maxW: 980 };

/** 上に見出し、下に項目を縦に積む。領域が低ければ縮める。幅の広い領域でも、行は `maxW` まで */
export function warningLayout(width: number, height: number, count: number): WarningLayout {
  const natural =
    WARNING.bannerH + WARNING.bannerGap + count * WARNING.rowH + (count - 1) * WARNING.gap;
  const scale = Math.min(1, height / natural);
  const k = (v: number) => v * scale;
  const w = Math.min(width, WARNING.maxW);
  const x = (width - w) / 2;
  const top = (height - k(natural)) / 2;
  const banner = { x, y: top, width: w, height: k(WARNING.bannerH) };
  const rows = Array.from({ length: count }, (_, i) => ({
    x,
    y: top + k(WARNING.bannerH + WARNING.bannerGap) + i * k(WARNING.rowH + WARNING.gap),
    width: w,
    height: k(WARNING.rowH),
  }));
  return { scale, banner, rows };
}
