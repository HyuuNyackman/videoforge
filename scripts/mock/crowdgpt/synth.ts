// 語りを VOICEVOX ENGINE で合成する。エンジンは Docker で動かしておく (既定は 127.0.0.1:50021)。
import { createSpeechEngineClient } from "../../../src/speech/client.js";
import { wavDurationMs } from "../../../src/speech/wav.js";
import { concatNarration, timingFromDurations, type NarrationTiming } from "./audio.js";
import { NARRATION, STYLE_ID } from "./narration.js";

export interface SynthResult {
  /** つないだ語りの WAV */
  wav: Uint8Array;
  durationsMs: number[];
  timing: NarrationTiming;
}

export async function synthNarration(baseUrl: string): Promise<SynthResult> {
  const client = createSpeechEngineClient({ baseUrl });
  await client.health();
  const wavs: Uint8Array[] = [];
  for (const line of NARRATION) {
    wavs.push(await client.synthesize({ text: line.reading, styleId: STYLE_ID }));
  }
  const durationsMs = wavs.map(wavDurationMs);
  return { wav: concatNarration(wavs), durationsMs, timing: timingFromDurations(durationsMs) };
}
