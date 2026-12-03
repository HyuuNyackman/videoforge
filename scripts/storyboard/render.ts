// 手書きのストーリーボード (場面つきの台本) から、本番と同じ経路 (正規化 → タイムライン → 描画) で Shorts を描く。
// 音声は VOICEVOX ENGINE (既定は青山龍星) で合成し、テロップと効果音も付ける。LLM は呼ばない。
// 先に VOICEVOX ENGINE を起動しておく (`docker run --rm -p 50021:50021 voicevox/voicevox_engine:cpu-<版>`)。
// 使い方: pnpm exec tsx scripts/storyboard/render.ts <台本の JSON> [--out <ディレクトリ>] [--voicevox-url <URL>] [--no-video]
// 出力: <out>/shorts.mp4、<out>/sfx.txt (効果音を鳴らす時刻の一覧)、
//       <out>/stills/ (場面ごとの終わりの静止画と、仕組みの各手順の途中の静止画)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Script } from "../../src/core/script-schema.js";
import { FPS, segmentSpan } from "../../src/render/frames.js";
import { SHORTS_ID } from "../../src/render/remotion/ids.js";
import { RenderInput } from "../../src/render/schema.js";
import { timelineSceneEvents } from "../../src/render/scene-timing.js";
import {
  DEFAULT_SFX_DUCK,
  DEFAULT_SFX_VOLUME,
  buildSfxCues,
  describeSfxCues,
  speechFrameRanges,
} from "../../src/render/sfx.js";
import { normalizeScenes } from "../../src/script/scene.js";
import { createSpeechEngineClient } from "../../src/speech/client.js";
import { wavDurationMs } from "../../src/speech/wav.js";
import { mechanismTiming } from "../../src/render/mechanism-timing.js";
import { buildShorts } from "../../src/timeline/build.js";

const ENTRY = new URL("../../src/render/remotion/entry.ts", import.meta.url).pathname;
/** 青山龍星 (ノーマル) のスタイル ID */
const STYLE_ID = 13;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      "no-video": { type: "boolean", default: false },
      "no-sfx": { type: "boolean", default: false },
      "voicevox-url": { type: "string", default: "http://127.0.0.1:50021" },
    },
  });
  const file = positionals[0];
  if (file === undefined) throw new Error("台本の JSON を指定してください");
  const name = basename(file, ".json");
  const out = resolve(values.out ?? join("runs", "storyboard", name));
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  const normalized = normalizeScenes(raw);
  for (const warning of normalized.warnings) console.log(`警告: ${warning}`);
  const script = Script.parse(normalized.value);

  const lines = [
    ...script.sections.flatMap((section) => section.lines),
    script.shorts.hook,
    script.shorts.outro,
  ];
  const client = createSpeechEngineClient({ baseUrl: values["voicevox-url"] });
  await client.health();
  const wavs = new Map<string, Uint8Array>();
  for (const line of lines) {
    wavs.set(line.id, await client.synthesize({ text: line.text, styleId: STYLE_ID }));
  }
  const durations = new Map([...wavs].map(([id, wav]) => [id, wavDurationMs(wav)]));
  const shorts = buildShorts(script, durations, { lineMs: 150, sectionMs: 400 }, 60_000);
  if (shorts.timeline === undefined) throw new Error(shorts.reason ?? "Shorts を作れません");
  const timeline = shorts.timeline;

  const input = RenderInput.parse({
    schemaVersion: 1,
    theme: "auto",
    topic: { kind: "news", title: script.metadata.title, facts: [] },
    landscape: timeline,
    shorts: timeline,
    ...(values["no-sfx"] ? {} : { sfx: { volume: DEFAULT_SFX_VOLUME, duck: DEFAULT_SFX_DUCK } }),
  });
  const publicDir = join(out, "input");
  await mkdir(join(publicDir, "audio"), { recursive: true });
  for (const segment of timeline.segments) {
    for (const line of segment.lines) {
      await writeFile(join(publicDir, "audio", `${line.id}.wav`), wavs.get(line.id)!);
    }
  }
  await writeFile(join(out, "render-input.json"), `${JSON.stringify(input, null, 2)}\n`);
  await writeFile(
    join(out, "events.json"),
    `${JSON.stringify(timelineSceneEvents(timeline), null, 2)}\n`,
  );

  const cues = buildSfxCues(timelineSceneEvents(timeline), speechFrameRanges(timeline), {
    enabled: input.sfx !== undefined,
    ...(input.sfx ?? { volume: 0, duck: 0 }),
  });
  await writeFile(join(out, "sfx.txt"), describeSfxCues(cues));

  const [{ bundle }, { ensureBrowser, renderMedia, renderStill, selectComposition }] =
    await Promise.all([import("@remotion/bundler"), import("@remotion/renderer")]);
  await ensureBrowser();
  const serveUrl = await bundle({
    entryPoint: ENTRY,
    publicDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".tsx", ".js"] },
      },
    }),
  });
  const inputProps = { input };
  const composition = await selectComposition({ serveUrl, id: SHORTS_ID, inputProps });
  console.log(
    `${composition.width}x${composition.height} ${composition.durationInFrames} フレーム`,
  );

  await mkdir(join(out, "stills"), { recursive: true });
  const stillStart = performance.now();
  const still = async (frame: number, file: string): Promise<void> => {
    await renderStill({
      composition,
      serveUrl,
      frame: Math.max(0, Math.min(composition.durationInFrames - 1, frame)),
      inputProps,
      output: join(out, "stills", file),
      imageFormat: "png",
    });
  };
  for (const segment of timeline.segments) {
    const span = segmentSpan(segment);
    await still(span.from + Math.floor(span.durationInFrames * 0.95), `${segment.id}-end.png`);
    // 仕組みの各手順の途中 (動きの真ん中)
    const visual = segment.visual;
    if (visual?.component === "mechanism") {
      const t = mechanismTiming(visual, span.durationInFrames);
      for (const step of t.steps.filter((s) => s.phase === "now")) {
        const mid = Math.round((step.start + step.end) / 2);
        await still(span.from + mid, `${segment.id}-step${step.index + 1}-${step.verb}.png`);
      }
    }
  }
  // つかみの × (付いて 1 秒あと)・題 (出た直後と、1.5 秒あと)・数え上がりの終わりの静止画
  for (const event of timelineSceneEvents(timeline)) {
    const name = `${event.segmentId}-${event.kind}`;
    if (event.kind === "cross" && event.index === 0) await still(event.frame + 30, `${name}.png`);
    if (event.kind === "titleGlitch") {
      await still(event.frame + 8, `${name}.png`);
      await still(event.frame + 45, `${name}-late.png`);
    }
    if (event.kind === "countEnd") await still(event.frame + 6, `${name}.png`);
  }
  console.log(`静止画: ${Math.round(performance.now() - stillStart)} ms`);

  if (!values["no-video"]) {
    const start = performance.now();
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      outputLocation: join(out, "shorts.mp4"),
      inputProps,
    });
    console.log(`動画: ${Math.round(performance.now() - start)} ms (${FPS} fps)`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
