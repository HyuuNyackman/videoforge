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
export type BackdropPattern = "dots" | "shield" | "speed" | "grid" | "network" | "pipeline" | "ai";

const PATTERN_WORDS: readonly (readonly [BackdropPattern, RegExp])[] = [
  [
    "shield",
    /安全|セキュリティ|脆弱|攻撃|認証|暗号|鍵|権限|漏洩|漏れ|悪意|マルウェア|security|auth|vulnerab|crypto/i,
  ],
  [
    "pipeline",
    /CI|自動化|ビルド|デプロイ|パイプライン|ワークフロー|リリース作業|pipeline|workflow|deploy/u,
  ],
  ["ai", /(?<![A-Za-z])AI(?![a-z])|モデル|推論|生成|LLM|機械学習|学習|inference/u],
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

/** 背景に流す、題材のアイコン (模様ごと。名前は `icon-names.ts` の一覧から) */
export const BACKDROP_ICONS: Record<BackdropPattern, readonly string[]> = {
  shield: ["key", "shield", "lock"],
  speed: ["zap", "clock", "cpu", "terminal"],
  grid: ["database", "chart", "file", "folder"],
  network: ["network", "globe", "server", "wifi", "cloud"],
  pipeline: ["git-branch", "git-merge", "check", "package", "terminal"],
  ai: ["bot", "brain", "message", "cpu", "zap"],
  dots: ["code", "terminal", "cpu", "package"],
};

/** 背景のアイコン: 小さく薄く、数は増やさず、ゆっくり適当な向きに流す (全場面で共通) */
export const BACKDROP_ICON = {
  count: 12,
  /** 大きさの範囲 (px) */
  size: { min: 44, max: 88 },
  /** 透明度の範囲 */
  opacity: { min: 0.08, max: 0.12 },
  /** 流れる速さの範囲 (px/フレーム) */
  speed: { min: 0.15, max: 0.4 },
} as const;
