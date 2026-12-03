// 語りを VOICEVOX ENGINE で合成する。エンジンは Docker で動かしておく (既定は 127.0.0.1:50021)。
// 声の調子: 抑揚 intonationScale 1.2。句読点の間 (pauseLengthScale) は既定のまま。
// 引っかかりやすい語は、合成のあいだだけユーザー辞書に入れる (終わったら元に戻す)。
// API は VOICEVOX ENGINE 0.26.2 の /openapi.json で確かめた (2026-12-03)。
import {
  PronunciationEntry,
  createUserDictClient,
  withUserDictionary,
} from "../../../src/speech/dictionary/index.js";
import { wavDurationMs } from "../../../src/speech/wav.js";
import { concatNarration, timingFromDurations, type NarrationTiming } from "./audio.js";
import { NARRATION } from "./narration.js";

export const INTONATION_SCALE = 1.2;

/** 辞書に入れる語。アクセント型は音が下がるモーラの位置 (0 は平板)。筆者の見立てで、聞いて確かめた値ではない */
export const DICT_WORDS = [
  { surface: "クラウドジーピーティー", reading: "クラウドジーピーティー", accentType: 0 },
  { surface: "ジーピーユー", reading: "ジーピーユー", accentType: 0 },
  { surface: "ピーシー", reading: "ピーシー", accentType: 0 },
  { surface: "パラメータ", reading: "パラメータ", accentType: 3 },
  { surface: "データセンター", reading: "データセンター", accentType: 4 },
] as const;

/**
 * 「万」と「パラメータ」のあいだに空白を入れる。数字と続けて読むと 1 つのアクセント句になり、辞書の語が効かない
 */
export const splitNumberUnit = (text: string): string =>
  text.replace("万パラメータ", "万 パラメータ");

export interface SynthResult {
  /** つないだ語りの WAV */
  wav: Uint8Array;
  durationsMs: number[];
  timing: NarrationTiming;
}

async function post(baseUrl: string, path: string, params: Record<string, string>, body?: unknown) {
  const response = await fetch(`${baseUrl}${path}?${new URLSearchParams(params)}`, {
    method: "POST",
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${path} が失敗しました: ${response.status}`);
  return response;
}

async function synthLine(baseUrl: string, styleId: number, text: string): Promise<Uint8Array> {
  const speaker = String(styleId);
  const query = (await (await post(baseUrl, "/audio_query", { text, speaker })).json()) as Record<
    string,
    unknown
  >;
  query.intonationScale = INTONATION_SCALE;
  const synth = await post(baseUrl, "/synthesis", { speaker }, query);
  return new Uint8Array(await synth.arrayBuffer());
}

export async function synthNarration(baseUrl: string, styleId: number): Promise<SynthResult> {
  const entries = DICT_WORDS.map((w) => PronunciationEntry.parse({ ...w, mode: "dict" }));
  const wavs = await withUserDictionary(createUserDictClient({ baseUrl }), entries, async () => {
    const out: Uint8Array[] = [];
    for (const line of NARRATION) {
      out.push(await synthLine(baseUrl, styleId, splitNumberUnit(line.reading)));
    }
    return out;
  });
  const durationsMs = wavs.map(wavDurationMs);
  return { wav: concatNarration(wavs), durationsMs, timing: timingFromDurations(durationsMs) };
}
