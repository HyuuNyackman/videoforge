import { pickIndex, seedOf } from "./scene-variants.js";

// 場面の色の決まり (設定)。1 本の動画には、題材から決まる主色 1 つと、その同系の補助だけを使う。
// 意味のある色だけ別にする: 警告 = 赤、良い・成功 = 緑、強調 = 黄。意味のない色替えはしない。

/** 主色の候補。題材の名前から 1 つ決まる。`sub` は同じ色相の淡い色 */
export const SCENE_PALETTES = [
  { id: "cyan", main: "#00e5ff", sub: "#8ff3ff" },
  { id: "violet", main: "#b78cff", sub: "#dccaff" },
  { id: "magenta", main: "#ff3df2", sub: "#ff9af8" },
  { id: "blue", main: "#5b8cff", sub: "#a9c3ff" },
] as const;

export interface ScenePalette {
  main: string;
  sub: string;
}

/** 意味のある色 */
export const MEANING_COLORS = {
  /** 警告・危険・弾かれたもの */
  alert: "#ff3d5a",
  /** 良い・成功・勝ち */
  good: "#3dffa8",
  /** 強調 */
  emphasis: "#ffd23d",
} as const;

/** 題材の名前から、その動画の主色と補助を決める */
export function paletteFor(topicName: string): ScenePalette {
  const palette = SCENE_PALETTES[pickIndex(seedOf([topicName]), 7, SCENE_PALETTES.length)]!;
  return { main: palette.main, sub: palette.sub };
}

/** 題材の背景の模様 */
export type BackdropPattern = "dots" | "shield" | "speed" | "grid" | "network";

const PATTERN_WORDS: readonly (readonly [BackdropPattern, RegExp])[] = [
  [
    "shield",
    /安全|セキュリティ|脆弱|攻撃|認証|暗号|鍵|権限|漏洩|漏れ|悪意|マルウェア|security|auth|vulnerab|crypto/i,
  ],
  ["network", /ネットワーク|通信|分散|つながり|接続|P2P|network|distributed/i],
  ["speed", /速|高速|パフォーマンス|軽量|レイテンシ|起動|ビルド|fast|speed|perf|latency/i],
  ["grid", /データ|DB|ベース|ストレージ|テーブル|SQL|ログ|data|storage|table/i],
];

/** 題材の言葉から、背景の模様を決める。当てはまる言葉がなければ、無地の点の格子 */
export function patternFor(...texts: readonly (string | undefined)[]): BackdropPattern {
  const text = texts.filter((t): t is string => t !== undefined).join(" ");
  for (const [pattern, words] of PATTERN_WORDS) if (words.test(text)) return pattern;
  return "dots";
}
