import { LANDSCAPE, PORTRAIT } from "./frames.js";
import type { RenderVisual } from "./schema.js";
import { wrapSubtitle } from "./subtitle.js";

export type Layout = "landscape" | "portrait";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 横と縦で変える寸法 (px)。`subtitleWidth` は字幕の 1 行の上限 (全角 = 1) */
export const SIZES = {
  landscape: {
    pad: 100,
    heading: 56,
    body: 48,
    small: 34,
    subtitle: 54,
    subtitleBottom: 90,
    subtitleWidth: 30,
  },
  portrait: {
    pad: 70,
    heading: 60,
    body: 46,
    small: 34,
    subtitle: 58,
    subtitleBottom: 300,
    subtitleWidth: 15,
  },
} as const;

export const CANVAS: Record<Layout, { width: number; height: number }> = {
  landscape: LANDSCAPE,
  portrait: PORTRAIT,
};

export const SUBTITLE_LINE_HEIGHT = 1.45;
export const HEADING_LINE_HEIGHT = 1.3;
/** 見出しとパネルのあいだ */
const HEADING_GAP = 40;
/** パネルの高さの下限。これを割るほど字幕が多いときは、字幕の行数を数え直す前提で、この高さを確保する */
const MIN_PANEL_HEIGHT = 240;

/** 画面の部品の種類。`repoCard`・`articleCard` と、部品の指定がない区間は題材のカード (`topicCard`)。 */
export type PanelKind =
  Exclude<RenderVisual["component"], "repoCard" | "articleCard"> | "topicCard";

export function panelKind(visual: RenderVisual | undefined): PanelKind {
  if (visual === undefined || visual.component === "repoCard" || visual.component === "articleCard")
    return "topicCard";
  return visual.component;
}

/**
 * 部品ごとの、パネルの下端と字幕の上端のあいだの余白 (px)。字幕に使える下端の余白は、
 * この余白と字幕の行数で決まる。面を持つ部品 (カード・箇条書き・コード・表) は広めにとり、
 * 面を持たない短い部品 (題・数字) は狭めにとる。
 */
export const SUBTITLE_CLEARANCE: Record<PanelKind, number> = {
  topicCard: 40,
  bullets: 40,
  code: 40,
  compare: 40,
  title: 24,
  stat: 24,
  hook: 40,
  network: 40,
  mechanism: 40,
  counter: 40,
  outro: 40,
  versus: 40,
  procedure: 40,
  warning: 40,
  chart: 40,
  snippet: 40,
  stack: 40,
  timeline: 40,
  beforeafter: 40,
  benefits: 40,
  browser: 40,
};

/** 場面の部品の種類。ネオンの見た目で、図を領域いっぱいに描く */
export const SCENE_KINDS: readonly PanelKind[] = [
  "hook",
  "network",
  "mechanism",
  "counter",
  "outro",
  "versus",
  "procedure",
  "warning",
  "chart",
  "snippet",
  "stack",
  "timeline",
  "beforeafter",
  "benefits",
  "browser",
];
export const isSceneKind = (kind: PanelKind): boolean => SCENE_KINDS.includes(kind);
/** 場面の図の上に取る、画面の上端の表示 (場面の名前と時刻) の高さ (px) */
export const SCENE_HUD_HEIGHT = 0;

/** 字幕を折り返したときの行 */
export function subtitleRows(text: string, layout: Layout): string[] {
  return wrapSubtitle(text, SIZES[layout].subtitleWidth);
}

/** 見出しを折り返したときの行 (見出しは 1 行が基本で、長いときだけ折る) */
export function headingRows(heading: string, layout: Layout): string[] {
  const s = SIZES[layout];
  const width = CANVAS[layout].width - s.pad * 2;
  return wrapSubtitle(heading, width / s.heading);
}

export interface SegmentLayoutArgs {
  layout: Layout;
  kind: PanelKind;
  heading?: string | undefined;
  /** 区間のセリフのうち、いちばん行数が多いものの行数 */
  subtitleLines: number;
  /** 字幕の領域の高さ (px)。指定すれば、行数からは計算しない (テロップの帯) */
  subtitleHeight?: number;
  /** 字幕を出さない。部品の領域が、字幕の領域のぶん広がる (下端は、動画の下から `subtitleBottom` 上) */
  noSubtitle?: boolean;
}

export interface SegmentLayout {
  heading: Rect | null;
  headingRows: string[];
  /** 部品を置ける領域。字幕とは重ならない */
  panel: Rect;
  /** 字幕の領域 (下端は動画の下から `subtitleBottom` 上) */
  subtitle: Rect;
}

/**
 * 1 区間の配置を決める。見出しを上、字幕を下 (行数ぶんの高さ) に置き、そのあいだを部品の領域にする。
 * 字幕の行数が増えると、部品の領域のほうが縮む。
 */
export function segmentLayout(args: SegmentLayoutArgs): SegmentLayout {
  const { layout, kind } = args;
  const s = SIZES[layout];
  const canvas = CANVAS[layout];
  const width = canvas.width - s.pad * 2;

  const lines = Math.max(1, args.subtitleLines);
  const subtitleHeight =
    args.subtitleHeight ?? Math.ceil(lines * s.subtitle * SUBTITLE_LINE_HEIGHT);
  const subtitle: Rect = {
    x: s.pad,
    y: canvas.height - s.subtitleBottom - subtitleHeight,
    width,
    height: subtitleHeight,
  };

  let top = isSceneKind(kind) ? s.pad + SCENE_HUD_HEIGHT : s.pad;
  let heading: Rect | null = null;
  let rows: string[] = [];
  if (args.heading !== undefined && args.heading !== "") {
    rows = headingRows(args.heading, layout);
    const height = Math.ceil(rows.length * s.heading * HEADING_LINE_HEIGHT);
    heading = { x: s.pad, y: top, width, height };
    top += height + HEADING_GAP;
  }

  const bottom =
    args.noSubtitle === true
      ? canvas.height - s.subtitleBottom
      : subtitle.y - SUBTITLE_CLEARANCE[kind];
  const panel: Rect = { x: s.pad, y: top, width, height: Math.max(MIN_PANEL_HEIGHT, bottom - top) };
  return { heading, headingRows: rows, panel, subtitle };
}

/** 2 つの矩形が重なるか (接するだけなら重ならない) */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
