import type { SpeechEngineClient } from "./client.js";
import {
  PronunciationEntry,
  applyReplacements,
  surfaceKey,
  withUserDictionary,
  type UserDictClient,
} from "./dictionary/index.js";
import { wavDurationMs } from "./wav.js";

export interface SpeechLine {
  id: string;
  speaker: string;
  text: string;
}

export interface SpokenLine {
  wav: Uint8Array;
  durationMs: number;
}

export interface SynthesizeLinesOptions {
  client: Pick<SpeechEngineClient, "synthesize">;
  userDict: UserDictClient;
  /** 辞書のファイルの語 (`dict` はユーザー辞書へ、`replace` は合成の前の文へ) */
  dictionary: readonly PronunciationEntry[];
  /** 台本の読みの案。辞書にない表記だけをユーザー辞書に足す */
  proposals: readonly { surface: string; reading: string }[];
  lines: readonly SpeechLine[];
  /** 台本の `speaker` から、エンジンのスタイルの ID */
  styleIdFor: (speaker: string) => number;
  speed?: number | undefined;
  /** 抑揚 (AudioQuery の intonationScale)。省くとエンジンの既定 */
  intonation?: number | undefined;
  log?: (message: string) => void;
}

/** 辞書と読みの案を合わせる。表記が重なるときは辞書が勝つ。使えない案は捨てる。 */
export function mergeEntries(
  dictionary: readonly PronunciationEntry[],
  proposals: readonly { surface: string; reading: string }[],
): PronunciationEntry[] {
  const merged = [...dictionary];
  const seen = new Set(dictionary.map((entry) => surfaceKey(entry.surface)));
  for (const proposal of proposals) {
    const key = surfaceKey(proposal.surface);
    if (seen.has(key)) continue;
    // 案にはアクセントがないので平板 (0) にする
    const parsed = PronunciationEntry.safeParse({ ...proposal, accentType: 0, mode: "dict" });
    if (!parsed.success) continue;
    seen.add(key);
    merged.push(parsed.data);
  }
  return merged;
}

/**
 * 行ごとに合成する。始めに辞書と読みの案をユーザー辞書に入れ、終わったら (失敗しても) 元に戻す。
 * `mode: replace` の語は、合成に渡す文だけを置き換える (字幕の文は呼び出し側のまま)。
 */
export async function synthesizeLines(
  options: SynthesizeLinesOptions,
): Promise<Map<string, SpokenLine>> {
  const { client, lines } = options;
  const log = options.log ?? (() => {});
  const entries = mergeEntries(options.dictionary, options.proposals);
  return withUserDictionary(
    options.userDict,
    entries,
    async () => {
      const spoken = new Map<string, SpokenLine>();
      for (const line of lines) {
        const text = applyReplacements(line.text, options.dictionary);
        const wav = await client.synthesize({
          text,
          styleId: options.styleIdFor(line.speaker),
          ...(options.speed === undefined ? {} : { speedScale: options.speed }),
          ...(options.intonation === undefined ? {} : { intonationScale: options.intonation }),
        });
        spoken.set(line.id, { wav, durationMs: wavDurationMs(wav) });
      }
      log(`${spoken.size} 行を合成しました`);
      return spoken;
    },
    {
      // 辞書の登録に失敗しても、読みが崩れるだけで合成はできるので、警告にして続ける
      onSetupError: (error) =>
        log(`警告: ユーザー辞書への登録に失敗しました。辞書なしで合成します: ${String(error)}`),
    },
  );
}
