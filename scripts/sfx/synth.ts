// 効果音をコードで作る。素材を借りないので、ライセンスの心配がない。
// 乱数は固定の種から作るので、いつ作っても同じ音になる。
import { SFX_NAMES, type SfxName } from "../../src/render/sfx.js";

export { SFX_NAMES, type SfxName };

/** サンプリング周波数 (Hz)。効果音は短いので、モノラル・16 bit で足りる */
export const SAMPLE_RATE = 44100;

/** 種から決まる乱数 (mulberry32)。0 以上 1 未満 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const frames = (seconds: number): number => Math.round(seconds * SAMPLE_RATE);

/** 立ち上がりを短いフェードで、後ろを指数で減らす包絡 */
function envelope(t: number, attack: number, decay: number): number {
  const rise = attack <= 0 ? 1 : Math.min(1, t / attack);
  return rise * Math.exp(-t / decay);
}

/** 位相を足していく正弦波。周波数が時間で変わる音を、つなぎ目なく作る */
function chirp(
  length: number,
  freqAt: (t: number) => number,
  shape: (phase: number) => number = Math.sin,
): Float32Array {
  const out = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    out[i] = shape(phase);
    phase += (TAU * freqAt(i / SAMPLE_RATE)) / SAMPLE_RATE;
  }
  return out;
}

/** 状態変数フィルターで、中心の周波数を動かせる帯域通過 */
function bandpass(input: Float32Array, centerAt: (t: number) => number, q: number): Float32Array {
  const out = new Float32Array(input.length);
  let low = 0;
  let band = 0;
  for (let i = 0; i < input.length; i++) {
    const f = 2 * Math.sin((Math.PI * centerAt(i / SAMPLE_RATE)) / SAMPLE_RATE);
    low += f * band;
    const high = (input[i] ?? 0) - low - band / q;
    band += f * high;
    out[i] = band;
  }
  return out;
}

function lowpass(input: Float32Array, cutoff: number): Float32Array {
  const out = new Float32Array(input.length);
  const a = 1 - Math.exp((-TAU * cutoff) / SAMPLE_RATE);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += a * ((input[i] ?? 0) - y);
    out[i] = y;
  }
  return out;
}

function noise(length: number, seed: number): Float32Array {
  const random = seededRandom(seed);
  return Float32Array.from({ length }, () => random() * 2 - 1);
}

/** 最大の振れ幅を `peak` にそろえ、最後を短くなだらかに切る */
function finish(samples: Float32Array, peak = 0.9): Float32Array {
  let max = 0;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  const gain = max === 0 ? 0 : peak / max;
  const fade = Math.min(samples.length, frames(0.005));
  return samples.map((s, i) => {
    const tail = samples.length - i;
    return s * gain * (tail < fade ? tail / fade : 1);
  });
}

/** シュッ: 帯域を上へ掃く雑音 (場面の切り替え) */
function swish(): Float32Array {
  const n = frames(0.28);
  const band = bandpass(noise(n, 11), (t) => 700 + t * 9000, 1.6);
  return finish(
    band.map((s, i) => {
      const t = i / SAMPLE_RATE;
      return s * Math.sin(Math.PI * Math.min(1, t / 0.28)) ** 1.5;
    }),
  );
}

/** ジジッ: 刻んだ雑音と、音程の乱れ (題のグリッチ) */
function glitch(): Float32Array {
  const n = frames(0.32);
  const grit = noise(n, 23);
  const tone = chirp(
    n,
    (t) => 420 + 380 * Math.sign(Math.sin(TAU * 31 * t)) + 900 * Math.sin(TAU * 7 * t),
    (p) => Math.sign(Math.sin(p)),
  );
  return finish(
    Float32Array.from({ length: n }, (_, i) => {
      const t = i / SAMPLE_RATE;
      const gate = Math.sin(TAU * 26 * t) > -0.2 ? 1 : 0.15;
      // 粗くした (ビットクラッシュ) 音
      const mixed = grit[i]! * 0.55 + tone[i]! * 0.3;
      const crushed = Math.round(mixed * 6) / 6;
      return crushed * gate * Math.min(1, (0.32 - t) / 0.08);
    }),
  );
}

/** ポッ: 短い低めの丸い音 (節点が灯る) */
function pop(): Float32Array {
  const n = frames(0.14);
  const body = chirp(n, (t) => 520 + 380 * Math.exp(-t / 0.02));
  return finish(body.map((s, i) => s * envelope(i / SAMPLE_RATE, 0.002, 0.035)));
}

/** ピッ: 高く短い (粒が届く) */
function ping(): Float32Array {
  const n = frames(0.12);
  const body = chirp(n, () => 1900);
  const over = chirp(n, () => 3800);
  return finish(
    body.map((s, i) => (s + over[i]! * 0.25) * envelope(i / SAMPLE_RATE, 0.001, 0.028)),
  );
}

/** ブッ: 低く濁った音 (弾かれる) */
function thud(): Float32Array {
  const n = frames(0.28);
  const saw = chirp(
    n,
    (t) => 70 + 80 * Math.exp(-t / 0.05),
    (p) => ((p / TAU) % 1) * 2 - 1,
  );
  const body = lowpass(saw, 420);
  return finish(body.map((s, i) => s * envelope(i / SAMPLE_RATE, 0.003, 0.09)));
}

/** キン: 明るい金属の響き (結果が合わさる) */
function chime(): Float32Array {
  const n = frames(0.8);
  const partials: [ratio: number, gain: number, decay: number][] = [
    [1, 1, 0.3],
    [2.76, 0.5, 0.16],
    [5.4, 0.25, 0.08],
    [1.5, 0.35, 0.22],
  ];
  const out = new Float32Array(n);
  for (const [ratio, gain, decay] of partials) {
    const wave = chirp(n, () => 1318 * ratio);
    for (let i = 0; i < n; i++) {
      out[i] = out[i]! + wave[i]! * gain * envelope(i / SAMPLE_RATE, 0.001, decay);
    }
  }
  return finish(out);
}

/** カチ: 極めて短いクリック (数え上がり) */
function tick(): Float32Array {
  const n = frames(0.045);
  const click = noise(n, 31);
  const tone = chirp(n, () => 2600);
  return finish(
    Float32Array.from(
      { length: n },
      (_, i) => (click[i]! * 0.6 + tone[i]!) * envelope(i / SAMPLE_RATE, 0, 0.006),
    ),
  );
}

/** ジャン: 明るい和音と短い雑音の広がり (数え上がりの終わり) */
function finale(): Float32Array {
  const n = frames(1.1);
  const out = new Float32Array(n);
  // ド・ミ・ソ・ド (高)。のこぎり波に近い、倍音を足した音
  for (const [freq, gain] of [
    [523.25, 1],
    [659.25, 0.9],
    [783.99, 0.9],
    [1046.5, 0.7],
  ] as const) {
    for (const [harmonic, share] of [
      [1, 1],
      [2, 0.45],
      [3, 0.25],
      [4, 0.12],
    ] as const) {
      const wave = chirp(n, () => freq * harmonic);
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! + wave[i]! * gain * share * envelope(i / SAMPLE_RATE, 0.004, 0.42);
      }
    }
  }
  const wash = bandpass(noise(n, 47), () => 6000, 0.8);
  for (let i = 0; i < n; i++) {
    out[i] = out[i]! + wash[i]! * 0.5 * envelope(i / SAMPLE_RATE, 0, 0.07);
  }
  return finish(out);
}

const MAKERS: Record<SfxName, () => Float32Array> = {
  swish,
  glitch,
  pop,
  ping,
  thud,
  chime,
  tick,
  finale,
};

/** 名前の効果音の波形 (-1〜1) */
export function synthesize(name: SfxName): Float32Array {
  return MAKERS[name]();
}

/** 16 bit モノラルの WAV にする */
export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  put(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, dataBytes, true);
  samples.forEach((s, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true);
  });
  return out;
}
