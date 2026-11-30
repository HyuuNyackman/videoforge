import { z } from "zod";

// 計測の結果 (JSON) の形。複数の計測の結果を後から集めて比べるので、版を持つ。
// 時間はミリ秒、メモリは MB (1 MB = 1,000,000 バイトではなく 1,048,576 バイト)。

const Ms = z.number().int().nonnegative();
const Mb = z.number().nonnegative();

export const PocEnvironment = z.object({
  platform: z.string(),
  arch: z.string(),
  cpuModel: z.string(),
  /** `os.cpus()` の数 (ホストの論理コア) */
  logicalCores: z.number().int().positive(),
  /** このプロセスが使える数。`taskset` で絞ると小さくなる */
  availableParallelism: z.number().int().positive(),
  totalMemoryMb: Mb,
  nodeVersion: z.string(),
  /** GitHub Actions の上か */
  ci: z.boolean(),
});

export const PocVoicevox = z.object({
  image: z.string(),
  /** `docker run --cpus` の値。指定しなければ null */
  cpus: z.number().positive().nullable(),
  pullMs: Ms,
  /** 起動して `/version` に答えるまで */
  startMs: Ms,
  synthesisMs: Ms,
  lineCount: z.number().int().positive(),
  audioSec: z.number().positive(),
  /** 合成にかかった秒数 ÷ できた音声の秒数。小さいほど速い */
  rtf: z.number().positive(),
  peakContainerMemoryMb: Mb.nullable(),
});

export const PocRender = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().int().positive(),
  durationSec: z.number().positive(),
  /** 指定しなければ null (Remotion の既定) */
  concurrency: z.number().int().positive().nullable(),
  /** ブラウザーの用意 (初回は取得を含む) */
  browserMs: Ms,
  bundleMs: Ms,
  renderMs: Ms,
  outputBytes: z.number().int().positive(),
  /** このプロセスと子プロセスの RSS の合計の最大。共有のページを重ねて数える */
  peakMemoryMb: Mb,
});

export const PocResult = z.object({
  schemaVersion: z.literal(1),
  measuredAt: z.iso.datetime(),
  environment: PocEnvironment,
  sample: z.object({
    lineCount: z.number().int().positive(),
    characters: z.number().int().positive(),
  }),
  /** VOICEVOX を使わずに無音で測ったときは null */
  voicevox: PocVoicevox.nullable(),
  render: PocRender,
  totalMs: Ms,
});
export type PocResult = z.infer<typeof PocResult>;
