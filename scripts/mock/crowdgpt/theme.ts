// 色と、図の置き場の寸法。字幕の帯 (SUBTITLE) は図の領域 (FIGURE) と重ならない。
export const C = {
  bg: "#05060f",
  glow: "#0d1640",
  cyan: "#00e5ff",
  magenta: "#ff3df2",
  yellow: "#ffd23d",
  red: "#ff3d5a",
  violet: "#b78cff",
  green: "#3dffa8",
  text: "#eef7ff",
  muted: "#8fa3c8",
} as const;

export const MONO = "'Share Tech Mono', 'Noto Sans JP', monospace";

/** 図の領域と字幕の帯 (1920×1080) */
export const FIGURE = { top: 96, bottom: 836, cx: 960, cy: 466 } as const;
export const SUBTITLE = { left: 96, right: 96, top: 868, height: 150 } as const;

export interface Pt {
  x: number;
  y: number;
}
