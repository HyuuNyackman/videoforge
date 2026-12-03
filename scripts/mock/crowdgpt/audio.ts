// 語りの音声: 文ごとに合成し、すき間を空けて 1 本の WAV につなぐ。時刻は、合成した音声の長さから出す。

export const FPS = 30;
/** 最初の文の前と、文と文のあいだ、最後の文のあとの無音 (ミリ秒) */
export const LEAD_MS = 400;
export const GAP_MS = 380;
export const TAIL_MS = 1300;

export interface NarrationTiming {
  /** 各文の始まりと終わり (フレーム) */
  starts: number[];
  ends: number[];
  totalFrames: number;
}

/** 文の長さ (ミリ秒) から、各文の始まり・終わりのフレームと、全体のフレーム数を出す */
export function timingFromDurations(durationsMs: readonly number[]): NarrationTiming {
  const starts: number[] = [];
  const ends: number[] = [];
  let t = LEAD_MS;
  for (const d of durationsMs) {
    starts.push(Math.round((t / 1000) * FPS));
    ends.push(Math.round(((t + d) / 1000) * FPS));
    t += d + GAP_MS;
  }
  const lastEnd = t - GAP_MS;
  return { starts, ends, totalFrames: Math.ceil(((lastEnd + TAIL_MS) / 1000) * FPS) };
}

interface Pcm {
  sampleRate: number;
  data: Uint8Array;
}

/** PCM (16 bit・モノラル) の WAV から、サンプルレートと本体を取り出す */
function readPcm(wav: Uint8Array): Pcm {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4));
  let sampleRate = 0;
  let offset = 12;
  while (offset + 8 <= wav.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      if (view.getUint16(body + 2, true) !== 1 || view.getUint16(body + 14, true) !== 16) {
        throw new Error("モノラル 16 bit の WAV だけに対応しています");
      }
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === "data") {
      return { sampleRate, data: wav.subarray(body, Math.min(body + size, wav.byteLength)) };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("data チャンクがありません");
}

/** 文の WAV を、先頭と文のあいだの無音を入れて 1 本につなぐ。長さは `timingFromDurations` と合う */
export function concatNarration(wavs: readonly Uint8Array[]): Uint8Array {
  const pcms = wavs.map(readPcm);
  const rate = pcms[0]?.sampleRate ?? 24000;
  if (pcms.some((p) => p.sampleRate !== rate)) throw new Error("サンプルレートがそろっていません");
  const samples = (ms: number) => Math.round((ms / 1000) * rate) * 2;
  const total =
    samples(LEAD_MS) +
    pcms.reduce((n, p) => n + p.data.byteLength, 0) +
    samples(GAP_MS) * (pcms.length - 1) +
    samples(TAIL_MS);
  const out = new Uint8Array(44 + total);
  const view = new DataView(out.buffer);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  put(0, "RIFF");
  view.setUint32(4, 36 + total, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, total, true);
  let at = 44 + samples(LEAD_MS);
  pcms.forEach((p) => {
    out.set(p.data, at);
    at += p.data.byteLength + samples(GAP_MS);
  });
  return out;
}
