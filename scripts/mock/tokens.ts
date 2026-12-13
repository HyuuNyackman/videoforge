// 見た目の方針 (docs/design/visual-style.md) のモック用の色のトークン。
// 本番の描画 (src/render/) には、まだ入れていない。モックの静止画と計測にだけ使う。

export interface NeonTheme {
  id: string;
  /** 背景のいちばん暗い色と、中央の明かりの色 */
  base: string;
  baseGlow: string;
  /** 主の強調色 (見出し・枠・光) と、副の強調色 (数字・対比の片側) */
  primary: string;
  secondary: string;
  /** 注意・警告 */
  warn: string;
  /** 本文と、弱い文字 */
  text: string;
  muted: string;
  /** パネルの面 (半透明) */
  panel: string;
}

export const NEON_THEMES: Record<string, NeonTheme> = {
  cyan: {
    id: "cyan",
    base: "#05060f",
    baseGlow: "#0d1640",
    primary: "#00e5ff",
    secondary: "#ff3df2",
    warn: "#ffd23d",
    text: "#eef7ff",
    muted: "#8fa3c8",
    panel: "rgba(10, 18, 44, 0.78)",
  },
  lime: {
    id: "lime",
    base: "#04090a",
    baseGlow: "#0b2a26",
    primary: "#3dffa8",
    secondary: "#00c8ff",
    warn: "#ffd23d",
    text: "#effff8",
    muted: "#8fbfb0",
    panel: "rgba(6, 26, 24, 0.78)",
  },
  violet: {
    id: "violet",
    base: "#07040f",
    baseGlow: "#24104a",
    primary: "#b78cff",
    secondary: "#00e5ff",
    warn: "#ffd23d",
    text: "#f6f0ff",
    muted: "#a99cc8",
    panel: "rgba(24, 12, 48, 0.78)",
  },
  amber: {
    id: "amber",
    base: "#0a0604",
    baseGlow: "#3a1a08",
    primary: "#ffb23d",
    secondary: "#ff3d7f",
    warn: "#ffd23d",
    text: "#fff6ec",
    muted: "#c8aa8f",
    panel: "rgba(40, 20, 8, 0.78)",
  },
};

/** 色に透明度を足す (`#rrggbb` + 2 桁) */
export function alpha(hex: string, a: number): string {
  const v = Math.round(Math.min(1, Math.max(0, a)) * 255);
  return `${hex}${v.toString(16).padStart(2, "0")}`;
}

/**
 * 文字の光 (グロー)。芯 (細いにじみ) と、外の広いにじみの 2〜3 層にする。
 * 層を増やすほど描画が重くなるので、3 層までにする。
 */
export function textGlow(color: string, strength = 1): string {
  return [
    `0 0 ${4 * strength}px ${alpha(color, 0.9)}`,
    `0 0 ${14 * strength}px ${alpha(color, 0.6)}`,
    `0 0 ${36 * strength}px ${alpha(color, 0.35)}`,
  ].join(", ");
}

/** 枠の光 (box-shadow)。外と内の 2 層 */
export function boxGlow(color: string, strength = 1): string {
  return `0 0 ${22 * strength}px ${alpha(color, 0.45)}, inset 0 0 ${18 * strength}px ${alpha(color, 0.18)}`;
}
