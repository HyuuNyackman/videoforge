// ネオン HUD の色と光。Shorts の場面の見た目。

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

/** 色に透明度を足す (`#rrggbb` + 2 桁) */
export function alpha(hex: string, a: number): string {
  const v = Math.round(Math.min(1, Math.max(0, a)) * 255);
  return `${hex}${v.toString(16).padStart(2, "0")}`;
}

/** 文字の光 (グロー)。芯と、外の広いにじみの 3 層。層を増やすほど描画が重くなる */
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

/** 流れの色の種類ごとの色。データは主色、モデルは補助、結果は緑 (良い)、注意は赤 */
export function flowColors(look: { main: string; sub: string }) {
  return { data: look.main, model: look.sub, result: C.green, alert: C.red } as const;
}

/** 節点の組ごとの色 (組の番号 0〜3)。主色・補助・白・灰で分ける (色相は増やさない) */
export function groupColors(look: { main: string; sub: string }) {
  return [look.main, look.sub, C.text, C.muted] as const;
}
