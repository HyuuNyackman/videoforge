/** 描画の見た目。色だけを持ち、部品の形は変えない。 */
export interface Theme {
  id: string;
  /** 背景の 2 色 (斜めのグラデーション) */
  backgroundFrom: string;
  backgroundTo: string;
  /** カード・コードなどの面 */
  panel: string;
  text: string;
  muted: string;
  accent: string;
  /** 面の上の強調色の文字 */
  onAccent: string;
}

export const THEMES: readonly Theme[] = [
  {
    id: "dark",
    backgroundFrom: "#14171f",
    backgroundTo: "#1f2433",
    panel: "#262c3d",
    text: "#f2f4f8",
    muted: "#a3acc2",
    accent: "#5ec2ff",
    onAccent: "#0b1220",
  },
  {
    id: "light",
    backgroundFrom: "#f6f7fa",
    backgroundTo: "#e4e9f5",
    panel: "#ffffff",
    text: "#1b1f2a",
    muted: "#5b6478",
    accent: "#2f6bff",
    onAccent: "#ffffff",
  },
  {
    id: "sunset",
    backgroundFrom: "#2b1330",
    backgroundTo: "#5a2142",
    panel: "#3c1a40",
    text: "#fff3ec",
    muted: "#d9aebd",
    accent: "#ffb454",
    onAccent: "#2b1330",
  },
  {
    id: "forest",
    backgroundFrom: "#0f2420",
    backgroundTo: "#17382f",
    panel: "#1d4a3e",
    text: "#effaf4",
    muted: "#9cc7b6",
    accent: "#7be3a6",
    onAccent: "#0f2420",
  },
];

/** Shorts の場面 (ネオン HUD) の見た目。設定の選択肢 (`THEMES`) には入れず、場面があるときだけ使う */
export const NEON_THEME: Theme = {
  id: "neon",
  backgroundFrom: "#0d1640",
  backgroundTo: "#05060f",
  panel: "rgba(10, 18, 44, 0.78)",
  text: "#eef7ff",
  muted: "#8fa3c8",
  accent: "#00e5ff",
  onAccent: "#05060f",
};

/** 設定で「題材のキーで決める」を表す id。 */
export const AUTO_THEME = "auto";

/** 文字列の決まった数 (FNV-1a)。実行のたびに変わらないので、同じキーは同じテーマになる。 */
export function hashKey(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * テーマを選ぶ。`id` がテーマの id ならそれを使い、`auto` や知らない id のときは、
 * `key` (題材のキー) から決める。同じ `key` は、いつも同じテーマになる。
 */
export function pickTheme(id: string, key: string): Theme {
  const named = THEMES.find((theme) => theme.id === id);
  if (named) return named;
  return THEMES[hashKey(key) % THEMES.length]!;
}
