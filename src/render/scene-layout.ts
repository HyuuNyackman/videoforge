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
  /** 題の枠。領域の中央に大きく置く */
  title: Rect;
  /** 補助の 1 つの枠 (題の下)。補助がなければ無し */
  support: Rect | null;
}

const HOOK = { titleH: 340, supportH: 150, gap: 60, supportMaxW: 640 };

/** 題を大きく真ん中に、補助を 1 つだけ下に置く。領域が低ければ縮める */
export function hookLayout(width: number, height: number, hasSupport: boolean): HookLayout {
  const natural = HOOK.titleH + (hasSupport ? HOOK.gap + HOOK.supportH : 0);
  const scale = Math.min(1, height / natural);
  const k = (v: number) => v * scale;
  const top = (height - k(natural)) / 2;
  const title: Rect = { x: 0, y: top, width, height: k(HOOK.titleH) };
  const support: Rect | null = hasSupport
    ? {
        x: (width - Math.min(width, HOOK.supportMaxW)) / 2,
        y: top + k(HOOK.titleH + HOOK.gap),
        width: Math.min(width, HOOK.supportMaxW),
        height: k(HOOK.supportH),
      }
    : null;
  return { scale, title, support };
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

/** 字幕の帯を外して領域が広いとき、図を大きくする上限の倍率 */
const FIGURE_GROW = 1.3;

const VERSUS = { headH: 190, labelH: 48, cellH: 108, rowGap: 22, gap: 26, headGap: 30 };

/** 左右に 2 列を並べ、上に見出し、下に行を積む。領域が低ければ、縮める */
export function versusLayout(width: number, height: number, rowCount: number): VersusLayout {
  const natural =
    VERSUS.headH +
    VERSUS.headGap +
    rowCount * (VERSUS.labelH + VERSUS.cellH) +
    Math.max(0, rowCount - 1) * VERSUS.rowGap;
  const scale = Math.min(FIGURE_GROW, height / natural);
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
  /** 横に並べるか (領域が横長のとき) */
  horizontal: boolean;
  /** 縦に収まらず、Z の形に折ったか (左から右へ、行ごとに下へ) */
  folded: boolean;
  /** 段の枠 */
  cards: Rect[];
  /** 矢印 (段 i の端から段 i+1 の端へ) */
  arrows: { from: Pt; to: Pt }[];
  /** 段の中の絵の大きさと、ラベルの字の上限 */
  iconSize: number;
  labelSize: number;
}

const PROCEDURE = { cardH: 150, cardW: 700, arrowMin: 44, arrowMax: 90, minCardH: 104 };

/**
 * 段を 1 列に並べる。領域が横長 (幅が高さの 1.25 倍以上) なら横へ、そうでなければ縦へまっすぐ。
 * 縦に収まらないとき (段が低くなりすぎるとき) だけ、Z に折る (2 列で、左から右、行ごとに下へ)。
 */
export function procedureLayout(width: number, height: number, count: number): ProcedureLayout {
  if (width >= height * 1.25) {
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
    return {
      horizontal: true,
      folded: false,
      cards,
      arrows,
      iconSize: Math.round(cardH * 0.34),
      labelSize: 36,
    };
  }
  const gapFor = (cardH: number) =>
    clampNum(
      (height - count * cardH) / Math.max(1, count - 1),
      PROCEDURE.arrowMin,
      PROCEDURE.arrowMax,
    );
  // 縦にまっすぐ並べたときの、段の高さ。字幕の帯がなく領域が高ければ、基準より大きくする
  const wantH = Math.min(PROCEDURE.cardH * FIGURE_GROW, height / count - PROCEDURE.arrowMin);
  const cardH = Math.min(wantH, (height - PROCEDURE.arrowMin * (count - 1)) / count);
  if (cardH >= PROCEDURE.minCardH) {
    const cardW = Math.min(width * 0.9, PROCEDURE.cardW * FIGURE_GROW);
    const gap = gapFor(cardH);
    const top = (height - (cardH * count + gap * (count - 1))) / 2;
    const cards = Array.from({ length: count }, (_, i) => ({
      x: (width - cardW) / 2,
      y: top + i * (cardH + gap),
      width: cardW,
      height: cardH,
    }));
    const arrows = cards.slice(1).map((card, i) => ({
      from: { x: card.x + cardW / 2, y: cards[i]!.y + cardH + 6 },
      to: { x: card.x + cardW / 2, y: card.y - 6 },
    }));
    return {
      horizontal: false,
      folded: false,
      cards,
      arrows,
      iconSize: Math.round(cardH * 0.52),
      labelSize: Math.round(44 * Math.min(1.2, cardH / PROCEDURE.cardH)),
    };
  }
  // Z に折る: 2 列、行ごとに下へ
  const rows = Math.ceil(count / 2);
  const gapX = 56;
  const cardW = (width - gapX) / 2;
  const rowGap = PROCEDURE.arrowMin;
  const foldedH = Math.min(PROCEDURE.cardH, (height - rowGap * (rows - 1)) / rows);
  const top = (height - (foldedH * rows + rowGap * (rows - 1))) / 2;
  const cards = Array.from({ length: count }, (_, i) => ({
    x: (i % 2) * (cardW + gapX),
    y: top + Math.floor(i / 2) * (foldedH + rowGap),
    width: cardW,
    height: foldedH,
  }));
  const arrows = cards.slice(1).map((card, i) => {
    const prev = cards[i]!;
    return i % 2 === 0
      ? {
          from: { x: prev.x + cardW + 6, y: prev.y + foldedH / 2 },
          to: { x: card.x - 6, y: card.y + foldedH / 2 },
        }
      : {
          from: { x: prev.x + cardW / 2, y: prev.y + foldedH + 6 },
          to: { x: card.x + cardW / 2, y: card.y - 6 },
        };
  });
  return {
    horizontal: false,
    folded: true,
    cards,
    arrows,
    iconSize: Math.round(foldedH * 0.46),
    labelSize: 34,
  };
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
  const scale = Math.min(FIGURE_GROW, height / natural);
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
