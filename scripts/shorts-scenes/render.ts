// 手書きの台本 (場面つき) から、本番と同じ経路 (正規化 → タイムライン → 描画) で Shorts を描く。
// LLM と音声合成は呼ばない。セリフの長さは文字数から決め、音声は無音。
// 使い方: pnpm exec tsx scripts/shorts-scenes/render.ts <台本の JSON> [--out <ディレクトリ>] [--no-video] [--no-sfx] [--at <区間>@<区間の先頭からのフレーム>,...]
// 出力: <out>/shorts.mp4 と <out>/stills/<区間>-<位置>.png (場面ごとに途中と終わりの静止画)、
//       <out>/motion.txt (主役の動きの時刻の表。区間ごとに、同時に動く数と上限の判定),
//       <out>/sfx.txt (効果音を鳴らす時刻の一覧。音は無音の語りに重なる)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Script } from "../../src/core/script-schema.js";
import { FPS, segmentSpan } from "../../src/render/frames.js";
import { SHORTS_ID } from "../../src/render/remotion/ids.js";
import { RenderInput } from "../../src/render/schema.js";
import { MOTION_RULES, describeLeads, maxConcurrentLeads } from "../../src/render/motion-rules.js";
import { timelineSceneEvents, timelineSceneLeads } from "../../src/render/scene-timing.js";
import {
  DEFAULT_SFX_DUCK,
  DEFAULT_SFX_VOLUME,
  buildSfxCues,
  describeSfxCues,
  speechFrameRanges,
} from "../../src/render/sfx.js";
import { normalizeScenes } from "../../src/script/scene.js";
import { silentWav, wavDurationMs } from "../../src/speech/wav.js";
import { buildShorts } from "../../src/timeline/build.js";

const ENTRY = new URL("../../src/render/remotion/entry.ts", import.meta.url).pathname;
/** 動きのイベントのうち、少し後の静止画を撮るもの。同じ種類が何度も起きるものは、番号を付けて撮る */
const STILL_EVENTS = [
  "cross",
  "reject",
  "merge",
  "titleGlitch",
  "countEnd",
  "verdict",
  "crown",
  "stageOn",
  "stageDone",
  "alarm",
  "blink",
];
const INDEXED_EVENTS = ["verdict", "blink", "stageOn"];
/** 1 文字あたりの語りの長さ (ミリ秒)。話す速さ 5 文字/秒に合わせる */
const MS_PER_CHAR = 200;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      "no-video": { type: "boolean", default: false },
      "no-sfx": { type: "boolean", default: false },
      at: { type: "string" },
    },
  });
  const file = positionals[0];
  if (file === undefined) throw new Error("台本の JSON を指定してください");
  const name = basename(file, ".json");
  const out = resolve(values.out ?? join("runs", "shorts-scenes", name));
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  const normalized = normalizeScenes(raw);
  for (const warning of normalized.warnings) console.log(`警告: ${warning}`);
  const script = Script.parse(normalized.value);

  const lines = [
    ...script.sections.flatMap((section) => section.lines),
    script.shorts.hook,
    script.shorts.outro,
  ];
  const durations = new Map(
    lines.map((line) => [line.id, Math.max(1500, [...line.text].length * MS_PER_CHAR)]),
  );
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
      const wav = silentWav(line.durationMs);
      await writeFile(join(publicDir, "audio", `${line.id}.wav`), wav);
      void wavDurationMs(wav);
    }
  }
  await writeFile(join(out, "render-input.json"), `${JSON.stringify(input, null, 2)}\n`);
  await writeFile(
    join(out, "events.json"),
    `${JSON.stringify(timelineSceneEvents(timeline), null, 2)}\n`,
  );

  // 主役の動きの時刻の表。同時に動く数が上限を超える区間があれば、警告する
  const motionRows: string[] = [];
  for (const { segmentId, leads } of timelineSceneLeads(timeline)) {
    if (leads.length === 0) continue;
    const peak = maxConcurrentLeads(leads);
    const verdict = peak <= MOTION_RULES.maxLeads ? "ok" : "超過";
    motionRows.push(`## ${segmentId} 最大同時 ${peak} (上限 ${MOTION_RULES.maxLeads}) ${verdict}`);
    motionRows.push(describeLeads(leads));
    if (peak > MOTION_RULES.maxLeads) console.log(`警告: ${segmentId} は主役の動きが ${peak} 個`);
  }
  await writeFile(join(out, "motion.txt"), motionRows.join("\n"));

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
  for (const segment of timeline.segments) {
    const span = segmentSpan(segment);
    for (const [label, at] of [
      ["mid", 0.55],
      ["end", 0.95],
    ] as const) {
      const frame = Math.min(
        composition.durationInFrames - 1,
        span.from + Math.floor(span.durationInFrames * at),
      );
      await renderStill({
        composition,
        serveUrl,
        frame,
        inputProps,
        output: join(out, "stills", `${segment.id}-${label}.png`),
        imageFormat: "png",
      });
    }
  }
  // 動きのイベント (× が付く・弾く・合わさる・題・数え上がりの終わり) の少し後の静止画
  for (const event of timelineSceneEvents(timeline)) {
    if (!STILL_EVENTS.includes(event.kind)) continue;
    // 点滅は、点いている最初の瞬間を撮る
    const frame = Math.min(
      composition.durationInFrames - 1,
      event.frame + (event.kind === "blink" ? 2 : 6),
    );
    const suffix =
      event.index !== undefined && INDEXED_EVENTS.includes(event.kind) ? event.index : "";
    await renderStill({
      composition,
      serveUrl,
      frame,
      inputProps,
      output: join(out, "stills", `${event.segmentId}-${event.kind}${suffix}.png`),
      imageFormat: "png",
    });
  }
  // つかみの動きの順を確かめる、複数コマの静止画 (つかみの区間を、等間隔に 8 コマ)
  const hookSegment = timeline.segments.find((segment) => segment.visual?.component === "hook");
  if (hookSegment !== undefined) {
    const span = segmentSpan(hookSegment);
    for (let k = 1; k <= 8; k++) {
      const offset = Math.floor((span.durationInFrames * k) / 10);
      await renderStill({
        composition,
        serveUrl,
        frame: Math.min(composition.durationInFrames - 1, span.from + offset),
        inputProps,
        output: join(
          out,
          "stills",
          `${hookSegment.id}-strip${String(offset).padStart(3, "0")}.png`,
        ),
        imageFormat: "png",
      });
    }
  }
  // 指定したフレーム (`--at 区間@フレーム,...`) の静止画。動きの途中を確かめるときに使う
  for (const spec of (values.at ?? "").split(",").filter((part) => part !== "")) {
    const [id, offset] = spec.split("@");
    const segment = timeline.segments.find((candidate) => candidate.id === id);
    if (segment === undefined || offset === undefined)
      throw new Error(`--at が正しくありません: ${spec}`);
    const span = segmentSpan(segment);
    await renderStill({
      composition,
      serveUrl,
      frame: Math.min(composition.durationInFrames - 1, span.from + Number(offset)),
      inputProps,
      output: join(out, "stills", `${segment.id}-at${String(offset).padStart(4, "0")}.png`),
      imageFormat: "png",
    });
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
