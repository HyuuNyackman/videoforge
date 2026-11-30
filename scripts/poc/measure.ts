import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { LANDSCAPE_FILE, createRemotionRender, loadRenderInput } from "../../src/render/index.js";
import { dockerMemorySampler, processTreeSampler, startPeakSampler } from "./memory.js";
import { PocResult } from "./result-schema.js";
import { sampleLines, sampleScript } from "./sample-script.js";
import { buildRenderInput } from "./timeline.js";
import { silentWav, wavDurationMs } from "../../src/speech/wav.js";
import { startDockerEngine, synthesize, VOICEVOX_IMAGE, VOICEVOX_SPEAKER } from "./voicevox.js";

const USAGE = `使い方:
  pnpm poc:measure [--out <結果の JSON>] [--work-dir <作業のディレクトリ>]
                   [--concurrency <n>] [--voicevox-cpus <n>]
                   [--voicevox-url <URL> | --skip-voicevox] [--voicevox-image <イメージ>]

  既定は、Docker で VOICEVOX ENGINE を起動して合成し、その音声で 1080p・30fps を描く。
  --voicevox-url   すでに動いている ENGINE を使う (Docker を使わない。取得・起動の時間は測れない)
  --skip-voicevox  合成せず、文字数から決めた長さの無音で描く (描画だけを測る)
  --voicevox-cpus  ENGINE のコンテナの CPU 数の上限 (docker run --cpus)
  --concurrency    Remotion の並列数 (既定は Remotion の既定)`;

const MB = 1024 * 1024;
const round1 = (n: number) => Math.round(n * 10) / 10;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: "runs/poc/result.json" },
      "work-dir": { type: "string", default: "runs/poc/work" },
      concurrency: { type: "string" },
      "voicevox-cpus": { type: "string" },
      "voicevox-url": { type: "string" },
      "voicevox-image": { type: "string", default: VOICEVOX_IMAGE },
      "skip-voicevox": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const num = (label: string, v: string | undefined): number | null => {
    if (v === undefined) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${label} は正の整数にしてください: ${v}`);
    return n;
  };
  const concurrency = num("--concurrency", values.concurrency);
  const voicevoxCpus = num("--voicevox-cpus", values["voicevox-cpus"]);
  const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);

  const workDir = resolve(values["work-dir"]);
  const audioDir = join(workDir, "audio");
  await mkdir(audioDir, { recursive: true });
  const lines = sampleLines();
  const wallStart = performance.now();

  // 1・2. 音声
  const durations = new Map<string, number>();
  let voicevox: PocResult["voicevox"] = null;
  if (values["skip-voicevox"]) {
    log("合成を省いて、無音で描きます");
    for (const line of lines) {
      // 1 秒に 5.5 字ほどの速さ
      const ms = Math.round((line.text.length / 5.5) * 1000);
      await writeFile(join(audioDir, `${line.id}.wav`), silentWav(ms));
      durations.set(line.id, ms);
    }
  } else {
    const url = values["voicevox-url"];
    const engine =
      url === undefined
        ? await startDockerEngine({ image: values["voicevox-image"], cpus: voicevoxCpus, log })
        : { baseUrl: url, container: null, pullMs: 0, startMs: 0, stop: async () => {} };
    try {
      log(`合成します: ${lines.length} セリフ`);
      const mem =
        engine.container === null
          ? null
          : startPeakSampler(dockerMemorySampler(engine.container), 1000);
      const start = performance.now();
      for (const line of lines) {
        const wav = await synthesize(engine.baseUrl, line.text, VOICEVOX_SPEAKER);
        await writeFile(join(audioDir, `${line.id}.wav`), wav);
        durations.set(line.id, wavDurationMs(wav));
      }
      const synthesisMs = Math.round(performance.now() - start);
      const peak = mem === null ? null : await mem.stop();
      const audioSec = [...durations.values()].reduce((a, b) => a + b, 0) / 1000;
      voicevox = {
        image: url === undefined ? values["voicevox-image"] : `外部の ENGINE (${url})`,
        cpus: voicevoxCpus,
        pullMs: engine.pullMs,
        startMs: engine.startMs,
        synthesisMs,
        lineCount: lines.length,
        audioSec: round1(audioSec),
        rtf: Math.round((synthesisMs / 1000 / audioSec) * 1000) / 1000,
        peakContainerMemoryMb: peak === null ? null : round1(peak),
      };
      log(`合成が終わりました: ${synthesisMs} ms (音声 ${audioSec.toFixed(1)} 秒)`);
    } finally {
      await engine.stop();
    }
  }

  // 3. 描画
  const input = buildRenderInput(sampleScript, durations);
  await writeFile(join(workDir, "render-input.json"), JSON.stringify(input, null, 2));
  await loadRenderInput(workDir); // 描画が読むのと同じ検査を通す
  const outDir = join(workDir, "out");
  const outPath = join(outDir, LANDSCAPE_FILE);
  let timings:
    | Parameters<NonNullable<Parameters<typeof createRemotionRender>[0]>["onTimings"] & {}>[0]
    | undefined;
  const render = createRemotionRender({
    ...(concurrency === null ? {} : { concurrency }),
    onTimings: (t) => {
      timings = t;
    },
  });
  const memory = startPeakSampler(processTreeSampler(), 500);
  let peakMemoryMb: number;
  try {
    await render({ input, inputDir: workDir, outDir, log });
  } finally {
    peakMemoryMb = await memory.stop();
  }
  if (timings === undefined) throw new Error("描画の時間を取れませんでした");

  const result = PocResult.parse({
    schemaVersion: 1,
    measuredAt: new Date().toISOString(),
    environment: {
      platform: process.platform,
      arch: process.arch,
      cpuModel: os.cpus()[0]?.model ?? "不明",
      logicalCores: os.cpus().length,
      availableParallelism: os.availableParallelism(),
      totalMemoryMb: Math.round(os.totalmem() / MB),
      nodeVersion: process.version,
      ci: process.env["GITHUB_ACTIONS"] === "true",
    },
    sample: { lineCount: lines.length, characters: lines.reduce((n, l) => n + l.text.length, 0) },
    voicevox,
    render: {
      width: timings.width,
      height: timings.height,
      fps: timings.fps,
      durationSec: round1(timings.durationInFrames / timings.fps),
      concurrency,
      browserMs: timings.browserMs,
      bundleMs: timings.bundleMs,
      renderMs: timings.renderMs,
      outputBytes: (await stat(outPath)).size,
      peakMemoryMb: round1(peakMemoryMb),
    },
    totalMs: Math.round(performance.now() - wallStart),
  });
  await mkdir(resolve(values.out, ".."), { recursive: true });
  await writeFile(values.out, `${JSON.stringify(result, null, 2)}\n`);
  log(`結果を書きました: ${values.out}`);
  console.log(await readFile(values.out, "utf8"));
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
