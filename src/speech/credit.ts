import { ENGINES, type EngineId } from "./client.js";

/**
 * 概要欄に入れるクレジットの文。キャラ名ごとに 1 つ (重なりは除く)。
 * VOICEVOX は `VOICEVOX:<キャラ名>`。AivisSpeech は声のモデルごとに規約が違うので、
 * 暫定で `AivisSpeech:<キャラ名>` とする (声を決めるときに、モデルの規約で直す)。
 */
export function speechCredits(engine: EngineId, characterNames: readonly string[]): string[] {
  const label = ENGINES[engine].label;
  return [...new Set(characterNames)].map((name) => `${label}:${name}`);
}
