import type { Rect } from "./layout.js";

// 場面の図の配置 (純粋な計算)。領域 `area` の左上を (0, 0) とした座標で返し、すべて領域の中に収める。

export interface Pt {
  x: number;
  y: number;
}

// ---- つかみ ----

export interface HookLayout {
  /** 全体の縮み具合 (1 で基準の大きさ)。字の大きさに掛ける */
  scale: number;
  /** 題の枠。領域の中央に大きく置く */
  title: Rect;
}

const HOOK_TITLE_H = 340;

/** 題を領域の真ん中に大きく置く。領域が低ければ縮める */
export function hookLayout(width: number, height: number): HookLayout {
  const scale = Math.min(1, height / HOOK_TITLE_H);
  const h = HOOK_TITLE_H * scale;
  return { scale, title: { x: 0, y: (height - h) / 2, width, height: h } };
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

// ---- 第 2 弾の型 (グラフ・コード・積み重ね・年表・前と後・ブラウザの枠) ----
// どれも領域 (縦の Shorts では広い) の中央に、最大 `FIGURE_GROW` 倍まで大きく置く。

/** 領域に収まる倍率 (1 〜 `FIGURE_GROW`) */
const fitScale = (natural: number, height: number): number =>
  Math.min(FIGURE_GROW, height / natural);

export interface ChartLayout {
  scale: number;
  /** 棒の置き場 (いちばん大きい棒が占める枠)。値の比で、この枠の中に伸びる */
  slots: Rect[];
  /** 棒の名前の枠 */
  labels: Rect[];
  /** 棒が伸びる向き。縦 (下から上) か、横 (左から右) か */
  orientation: "vertical" | "horizontal";
}

const CHART = { areaH: 760, labelH: 70, gap: 26, barRowH: 120, nameW: 220 };

export function chartLayout(
  width: number,
  height: number,
  count: number,
  orientation: "vertical" | "horizontal",
): ChartLayout {
  if (orientation === "vertical") {
    const natural = CHART.areaH + CHART.labelH + 8;
    const scale = Math.min(FIGURE_GROW, height / natural);
    const top = (height - natural * scale) / 2;
    const slotW = (width - CHART.gap * (count - 1)) / count;
    const w = Math.min(slotW, 200);
    const total = w * count + CHART.gap * (count - 1);
    const x0 = (width - total) / 2;
    const slots = Array.from({ length: count }, (_, i) => ({
      x: x0 + i * (w + CHART.gap),
      y: top,
      width: w,
      height: CHART.areaH * scale,
    }));
    const labels = slots.map((s) => {
      const x = Math.max(0, s.x - CHART.gap / 2);
      return {
        x,
        y: s.y + s.height + 8,
        width: Math.min(width - x, s.width + CHART.gap),
        height: CHART.labelH * scale,
      };
    });
    return { scale, slots, labels, orientation };
  }
  const natural = count * CHART.barRowH + (count - 1) * CHART.gap;
  const scale = fitScale(natural, height);
  const top = (height - natural * scale) / 2;
  const rowH = CHART.barRowH * scale;
  const nameW = Math.min(CHART.nameW, width * 0.3);
  const slots = Array.from({ length: count }, (_, i) => ({
    x: nameW + 16,
    y: top + i * (rowH + CHART.gap * scale),
    width: width - nameW - 16 - 150,
    height: rowH,
  }));
  const labels = slots.map((s) => ({ x: 0, y: s.y, width: nameW, height: s.height }));
  return { scale, slots, labels, orientation };
}

export interface SnippetLayout {
  /** コードを載せる窓 (タイトルバーを含む) */
  panel: Rect;
  /** タイトルバーの高さ */
  barH: number;
  fontSize: number;
  lineH: number;
  padX: number;
  /** 1 行目の上端 (領域の座標) と、行の送り */
  firstY: number;
}

/** 等幅の字の幅 (em)。半角 0.6、全角 1 */
const monoEm = (text: string): number =>
  [...text].reduce((w, ch) => w + ((ch.codePointAt(0) ?? 0) < 0x80 ? 0.6 : 1), 0);

export function snippetLayout(
  width: number,
  height: number,
  lines: readonly string[],
): SnippetLayout {
  const padX = 36;
  const widest = Math.max(1, ...lines.map(monoEm));
  const fontSize = clampNum(Math.floor((width - padX * 2 - 24) / widest), 26, 56);
  const lineH = Math.round(fontSize * 1.65);
  const barH = 64;
  const padY = 34;
  const panelH = barH + padY * 2 + lineH * lines.length;
  const panelH2 = Math.min(panelH, height);
  const panel = { x: 0, y: (height - panelH2) / 2, width, height: panelH2 };
  return { panel, barH, fontSize, lineH, padX, firstY: panel.y + barH + padY };
}

export interface StackLayout {
  scale: number;
  /** 層の枠 (下から上) */
  layers: Rect[];
}

const STACK = { layerH: 128, gap: 14, maxW: 880 };

export function stackLayout(width: number, height: number, count: number): StackLayout {
  const natural = count * STACK.layerH + (count - 1) * STACK.gap;
  const scale = fitScale(natural, height);
  const h = STACK.layerH * scale;
  const gap = STACK.gap * scale;
  const w = Math.min(width, STACK.maxW);
  const top = (height - natural * scale) / 2;
  // 層の枠は、幅も高さも同じにする (今の層を大きく見せるのは、現れるときのばねの跳ねだけ)
  const layers = Array.from({ length: count }, (_, i) => ({
    x: (width - w) / 2,
    y: top + (count - 1 - i) * (h + gap),
    width: w,
    height: h,
  }));
  return { scale, layers };
}

export interface TimelineLayout {
  scale: number;
  /** 時間の線の x と、上下の端 */
  line: { x: number; y0: number; y1: number };
  /** 点の中心 */
  dots: Pt[];
  /** 「いつ」と名前を重ねて置く枠。`align` は、文字をそろえる側 */
  texts: { rect: Rect; align: "left" | "right" }[];
}

const TIMELINE = { step: 210, text: 130 };

/** `alternate` なら、線を真ん中に置き、文字を左右交互に。そうでなければ、線を左寄りに置き、文字は右 */
export function timelineLayout(
  width: number,
  height: number,
  count: number,
  alternate: boolean,
): TimelineLayout {
  const natural = (count - 1) * TIMELINE.step + TIMELINE.text;
  const scale = fitScale(natural, height);
  const step = TIMELINE.step * scale;
  const top = (height - (count - 1) * step) / 2;
  const x = alternate ? width / 2 : width * 0.2;
  const dots = Array.from({ length: count }, (_, i) => ({ x, y: top + i * step }));
  const h = TIMELINE.text * scale;
  const gap = 48;
  const texts = dots.map((d, i) => {
    const right = !alternate || i % 2 === 0;
    const w = right ? width - x - gap : x - gap;
    return {
      rect: { x: right ? x + gap : 0, y: d.y - h / 2, width: w, height: h },
      align: right ? ("left" as const) : ("right" as const),
    };
  });
  return { scale, line: { x, y0: dots[0]!.y, y1: dots[count - 1]!.y }, dots, texts };
}

export interface BeforeAfterLayout {
  scale: number;
  /** 表の枠 */
  screen: Rect;
  /** 表の題の帯 */
  head: Rect;
  /** 行の枠 */
  rows: Rect[];
  /** 行の中の、項目名の列の幅。残りが、前・後の列 */
  labelWidth: number;
}

const BEFORE_AFTER = { head: 110, rowH: 150, gap: 18, pad: 30, labelW: 0.27 };

export function beforeAfterLayout(width: number, height: number, count: number): BeforeAfterLayout {
  const natural =
    BEFORE_AFTER.head +
    BEFORE_AFTER.pad * 2 +
    count * BEFORE_AFTER.rowH +
    (count - 1) * BEFORE_AFTER.gap;
  const scale = fitScale(natural, height);
  const k = (v: number) => v * scale;
  const screen = { x: 0, y: (height - k(natural)) / 2, width, height: k(natural) };
  const head = { x: 0, y: screen.y, width, height: k(BEFORE_AFTER.head) };
  const rows = Array.from({ length: count }, (_, i) => ({
    x: k(BEFORE_AFTER.pad),
    y:
      screen.y +
      k(BEFORE_AFTER.head + BEFORE_AFTER.pad) +
      i * k(BEFORE_AFTER.rowH + BEFORE_AFTER.gap),
    width: width - k(BEFORE_AFTER.pad) * 2,
    height: k(BEFORE_AFTER.rowH),
  }));
  const labelWidth = (width - k(BEFORE_AFTER.pad) * 2) * BEFORE_AFTER.labelW;
  return { scale, screen, head, rows, labelWidth };
}

export interface BenefitsLayout {
  scale: number;
  /** 項目のカードの枠 */
  cards: Rect[];
  /** カードの中の、アイコンの枠・見出しと説明の枠・数の枠 (カードの左上が原点) */
  icon: Rect;
  body: Rect;
  stat: Rect;
}

const BENEFITS = { cardH: 150, gap: 20, icon: 96, pad: 28, stat: 330 };

/** 項目のカードを縦に並べ、領域に収める。数の枠は右、アイコンは左 */
export function benefitsLayout(width: number, height: number, count: number): BenefitsLayout {
  const natural = count * BENEFITS.cardH + (count - 1) * BENEFITS.gap;
  const scale = fitScale(natural, height);
  const k = (v: number) => v * scale;
  const top = (height - k(natural)) / 2;
  const cards = Array.from({ length: count }, (_, i) => ({
    x: 0,
    y: top + i * k(BENEFITS.cardH + BENEFITS.gap),
    width,
    height: k(BENEFITS.cardH),
  }));
  const h = k(BENEFITS.cardH);
  const icon = {
    x: k(BENEFITS.pad),
    y: (h - k(BENEFITS.icon)) / 2,
    width: k(BENEFITS.icon),
    height: k(BENEFITS.icon),
  };
  const stat = {
    x: width - k(BENEFITS.pad) - k(BENEFITS.stat),
    y: 0,
    width: k(BENEFITS.stat),
    height: h,
  };
  const bodyX = icon.x + icon.width + k(BENEFITS.pad);
  const body = { x: bodyX, y: 0, width: stat.x - bodyX - k(12), height: h };
  return { scale, cards, icon, body, stat };
}

export interface BrowserLayout {
  scale: number;
  /** 窓全体、上の帯 (点とアドレス)、アドレスの枠、ページの見出しの枠 (見出しがなければ高さ 0) */
  window: Rect;
  bar: Rect;
  url: Rect;
  title: Rect;
  /** 画面の要素の枠 */
  tiles: Rect[];
}

const BROWSER = { bar: 86, tile: 190, gap: 22, pad: 34, listTile: 120, title: 90 };

export function browserLayout(
  width: number,
  height: number,
  count: number,
  grid: boolean,
  hasTitle = false,
): BrowserLayout {
  const cols = grid ? 2 : 1;
  const rows = Math.ceil(count / cols);
  const tileH = grid ? BROWSER.tile : BROWSER.listTile;
  const titleH = hasTitle ? BROWSER.title : 0;
  const natural = BROWSER.bar + titleH + BROWSER.pad * 2 + rows * tileH + (rows - 1) * BROWSER.gap;
  const scale = fitScale(natural, height);
  const k = (v: number) => v * scale;
  const win = { x: 0, y: (height - k(natural)) / 2, width, height: k(natural) };
  const bar = { x: 0, y: win.y, width, height: k(BROWSER.bar) };
  const url = {
    x: k(150),
    y: win.y + k(18),
    width: width - k(150) - k(BROWSER.pad),
    height: k(BROWSER.bar - 36),
  };
  const tileW = (width - k(BROWSER.pad) * 2 - k(BROWSER.gap) * (cols - 1)) / cols;
  const tiles = Array.from({ length: count }, (_, i) => ({
    x: k(BROWSER.pad) + (i % cols) * (tileW + k(BROWSER.gap)),
    y:
      win.y + k(BROWSER.bar + titleH + BROWSER.pad) + Math.floor(i / cols) * k(tileH + BROWSER.gap),
    width: tileW,
    height: k(tileH),
  }));
  const title = {
    x: k(BROWSER.pad),
    y: win.y + k(BROWSER.bar + 14),
    width: width - k(BROWSER.pad) * 2,
    height: k(titleH),
  };
  return { scale, window: win, bar, url, title, tiles };
}
