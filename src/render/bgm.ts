import { hashKey } from "./theme.js";
import type { Bgm } from "./schema.js";

/** 設定の BGM */
export interface BgmSettings {
  enabled: boolean;
  files: readonly string[];
}

/** BGM の音量の既定 (0〜1)。声が聞こえるよう小さくする。 */
export const DEFAULT_BGM_VOLUME = 0.12;

/**
 * 設定の BGM から、この動画で使う 1 曲を選ぶ。無効なら `undefined` (BGM なし)。
 * 曲は `key` (題材のキー) で決めるので、同じ題材はいつも同じ曲になり、題材が変わると回る。
 */
export function chooseBgm(
  settings: BgmSettings,
  key: string,
  volume = DEFAULT_BGM_VOLUME,
): Bgm | undefined {
  if (!settings.enabled || settings.files.length === 0) return undefined;
  return { file: settings.files[hashKey(key) % settings.files.length]!, volume };
}
