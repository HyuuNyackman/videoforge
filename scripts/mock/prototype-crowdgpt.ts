// CrowdGPT の紹介動画の試作を、音声つきで描く (1920×1080、30fps、約 35 秒)。投稿はしない。
// VOICEVOX ENGINE を Docker で動かしておく:
//   docker run --rm -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-0.26.2
//
//   pnpm tsx scripts/mock/prototype-crowdgpt.ts [--reuse-audio] [--stills-only] [--frames 100,200]
//
// 出力: runs/prototypes/crowdgpt.mp4、確認用の静止画 runs/prototypes/crowdgpt-<文の番号>.png、概要欄の下書き。
// ffmpeg が無い環境では、動画の書き出し (renderMedia) が使えないので、--stills-only で静止画だけ出す。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { timingFromDurations, type NarrationTiming } from "./crowdgpt/audio.js";
import { CROWDGPT_ID } from "./crowdgpt/id.js";
import { NARRATION, SOURCE_URL, VOICE_CREDIT } from "./crowdgpt/narration.js";
import { synthNarration } from "./crowdgpt/synth.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const WORK = resolve("runs/mock/crowdgpt");
const PUBLIC = join(WORK, "public");
const OUT = resolve("runs/prototypes");
const ENGINE_URL = process.env.VOICEVOX_URL ?? "http://127.0.0.1:50021";

async function main() {
  const { values } = parseArgs({
    options: {
      "reuse-audio": { type: "boolean" },
      "stills-only": { type: "boolean" },
      frames: { type: "string" },
    },
  });
  await mkdir(PUBLIC, { recursive: true });
  await mkdir(OUT, { recursive: true });

  let timing: NarrationTiming;
  const timingFile = join(WORK, "timing.json");
  if (values["reuse-audio"]) {
    timing = JSON.parse(await readFile(timingFile, "utf8")) as NarrationTiming;
  } else {
    const synth = await synthNarration(ENGINE_URL);
    await writeFile(join(PUBLIC, "narration.wav"), synth.wav);
    timing = timingFromDurations(synth.durationsMs);
    await writeFile(timingFile, JSON.stringify(timing));
    console.log(`語り: 各文 ${synth.durationsMs.map((d) => (d / 1000).toFixed(1)).join(" / ")} 秒`);
  }
  console.log(
    `動画の長さ: ${(timing.totalFrames / 30).toFixed(1)} 秒 (${timing.totalFrames} フレーム)`,
  );

  const serveUrl = await bundle({
    entryPoint: join(HERE, "crowdgpt/entry.ts"),
    publicDir: PUBLIC,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".tsx", ".js"] },
      },
    }),
  });
  const inputProps = { timing };
  const composition = await selectComposition({ serveUrl, id: CROWDGPT_ID, inputProps });

  // 静止画: 各文の中ほど (文 1・3・4・5・6)。--frames で好きなフレームも出せる
  const mid = (n: number) =>
    Math.round(((timing.starts[n - 1] ?? 0) + (timing.ends[n - 1] ?? 0)) / 2);
  const extra = values.frames?.split(",").map(Number) ?? [];
  const stills = [
    ...[1, 3, 4, 5, 6].map((n) => ({ frame: mid(n), file: join(OUT, `crowdgpt-${n}.png`) })),
    ...extra.map((f) => ({ frame: f, file: join(WORK, `check-${f}.png`) })),
  ];
  for (const s of stills) {
    await renderStill({ composition, serveUrl, output: s.file, frame: s.frame, inputProps });
    console.log(`静止画 ${s.frame}: ${s.file}`);
  }
  if (values["stills-only"]) return;

  const out = join(OUT, "crowdgpt.mp4");
  const start = performance.now();
  await renderMedia({ composition, serveUrl, codec: "h264", outputLocation: out, inputProps });
  const seconds = (performance.now() - start) / 1000;
  console.log(`書きました: ${out}`);
  console.log(
    `描画 ${seconds.toFixed(1)} 秒 / 動画 ${(composition.durationInFrames / 30).toFixed(1)} 秒`,
  );

  const description = [
    "CrowdGPT: 個人の PC の GPU を持ち寄って、ひとつのモデルを学習するオープンソースのプロジェクト。",
    "",
    `出典: ${SOURCE_URL}`,
    VOICE_CREDIT,
    "",
    ...NARRATION.map((l) => l.display.replace(/\[\[|\]\]/g, "")),
  ].join("\n");
  await writeFile(join(OUT, "crowdgpt-description.txt"), `${description}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
