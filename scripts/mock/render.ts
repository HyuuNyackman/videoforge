// 見た目の方針のモックを描く。本番の描画とは別の、設計のための仮のコード。
//
//   pnpm tsx scripts/mock/render.ts            静止画を runs/mock/stills/ に書く
//   pnpm tsx scripts/mock/render.ts --bench    10 秒の場面を描き、見た目ごとの描画の時間を比べる
//   pnpm tsx scripts/mock/render.ts --pattern 02-terminal --out docs/design/style-patterns/02-terminal.png
//                                              見た目のパターン 1 つを、冒頭の場面の静止画にする
//   pnpm tsx scripts/mock/render.ts --list     パターンの一覧
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bundle } from "@remotion/bundler";
import { RenderInternals, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { DEFAULT_STILL_FRAME, PATTERN_COMPOSITION_ID } from "./pattern.js";
import { entrySource, isPatternId, listPatternIds } from "./pattern-files.js";

const ENTRY = fileURLToPath(new URL("./entry.ts", import.meta.url));
const PATTERN_ROOT = fileURLToPath(new URL("./pattern-root.tsx", import.meta.url));
const PATTERNS_DIR = fileURLToPath(new URL("./patterns/", import.meta.url));
/** 原寸の静止画。docs/ に置く版は、色数を減らして容量を抑える (docs/design/visual-style.md の「モック」) */
const OUT_DIR = resolve("runs/mock/stills");
const WORK_DIR = resolve("runs/mock");

/** 静止画: Composition の id、描くフレーム、ファイル名 */
const STILLS = [
  { id: "hook", frame: 45, file: "landscape-hook.png" },
  { id: "bullets", frame: 130, file: "landscape-bullets.png" },
  { id: "stat", frame: 60, file: "landscape-stat.png" },
  { id: "shorts", frame: 45, file: "shorts.png" },
  { id: "thumb-icon", frame: 0, file: "thumbnail-icon.png" },
  { id: "thumb-versus", frame: 0, file: "thumbnail-versus.png" },
] as const;

/** 計測: 今の見た目に近いもの、ネオン (CSS)、背景を画像にしたもの、全体の bloom */
const BENCH = ["bench-plain", "bullets", "bench-baked", "bench-bloom"] as const;

/** import の `.js` を `.ts`・`.tsx` に読み替えてバンドルする */
function bundleEntry(entryPoint: string, publicDir: string): Promise<string> {
  return bundle({
    entryPoint,
    publicDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".tsx", ".js"] },
      },
    }),
  });
}

/**
 * PNG を 256 色に減らす (docs/ に置く版の容量を抑える)。Remotion に同梱の FFmpeg を使う。
 * `RenderInternals` は Remotion の内部の API なので、版を上げたら動くか確かめる。
 */
async function quantizePng(input: string, output: string): Promise<void> {
  await RenderInternals.callFf({
    bin: "ffmpeg",
    args: [
      "-y",
      "-i",
      input,
      "-vf",
      "split[a][b];[a]palettegen=max_colors=256[p];[b][p]paletteuse=dither=sierra2_4a",
      output,
    ],
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
    cancelSignal: undefined,
  });
}

/** パターン 1 つを静止画にする。原寸は runs/mock/patterns/、`out` には 256 色の版を書く */
async function renderPattern(id: string, out: string | undefined): Promise<void> {
  const available = listPatternIds(await readdir(PATTERNS_DIR));
  if (!isPatternId(id) || !available.includes(id)) {
    throw new Error(
      `パターン「${id}」がありません。scripts/mock/patterns/ にあるもの: ${available.join(", ")}`,
    );
  }
  const workDir = join(WORK_DIR, "patterns");
  await mkdir(workDir, { recursive: true });
  const entry = join(workDir, `entry-${id}.ts`);
  await writeFile(
    entry,
    entrySource({
      entryDir: workDir,
      rootFile: PATTERN_ROOT,
      patternFile: join(PATTERNS_DIR, `${id}.tsx`),
    }),
  );
  const publicDir = join(WORK_DIR, "public");
  await mkdir(publicDir, { recursive: true });
  const serveUrl = await bundleEntry(entry, publicDir);
  const composition = await selectComposition({ serveUrl, id: PATTERN_COMPOSITION_ID });
  const stillFrame = composition.props["stillFrame"];
  const raw = join(workDir, `${id}.png`);
  await renderStill({
    composition,
    serveUrl,
    frame: typeof stillFrame === "number" ? stillFrame : DEFAULT_STILL_FRAME,
    output: raw,
    imageFormat: "png",
  });
  console.log(`書きました (原寸): ${raw}`);
  if (out !== undefined) {
    await mkdir(dirname(resolve(out)), { recursive: true });
    await quantizePng(raw, resolve(out));
    console.log(`書きました (256 色): ${resolve(out)}`);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      bench: { type: "boolean", default: false },
      concurrency: { type: "string" },
      pattern: { type: "string" },
      out: { type: "string" },
      list: { type: "boolean", default: false },
    },
  });
  if (values.list) {
    console.log(listPatternIds(await readdir(PATTERNS_DIR)).join("\n"));
    return;
  }
  if (values.pattern !== undefined) {
    await renderPattern(values.pattern, values.out);
    return;
  }
  const publicDir = join(WORK_DIR, "public");
  await mkdir(publicDir, { recursive: true });
  const serveUrl = await bundleEntry(ENTRY, publicDir);

  if (!values.bench) {
    await mkdir(OUT_DIR, { recursive: true });
    for (const s of STILLS) {
      const composition = await selectComposition({ serveUrl, id: s.id });
      await renderStill({
        composition,
        serveUrl,
        frame: s.frame,
        output: join(OUT_DIR, s.file),
        imageFormat: "png",
      });
      console.log(`書きました: ${join(OUT_DIR, s.file)}`);
    }
    return;
  }

  // 事前に描く背景 (背景を画像にする案)
  const bg = await selectComposition({ serveUrl, id: "background" });
  const bgFile = join(WORK_DIR, "bg-cyan.png");
  await renderStill({ composition: bg, serveUrl, output: bgFile, imageFormat: "png" });
  await copyFile(bgFile, join(publicDir, "bg-cyan.png"));
  // 背景の画像を配るため、もう一度バンドルする
  const benchUrl = await bundleEntry(ENTRY, publicDir);

  const concurrency = values.concurrency === undefined ? undefined : Number(values.concurrency);
  for (const id of BENCH) {
    const composition = await selectComposition({ serveUrl: benchUrl, id });
    const start = performance.now();
    await renderMedia({
      composition,
      serveUrl: benchUrl,
      codec: "h264",
      outputLocation: join(WORK_DIR, `${id}.mp4`),
      ...(concurrency === undefined ? {} : { concurrency }),
    });
    const ms = performance.now() - start;
    const fps = composition.durationInFrames / (ms / 1000);
    console.log(`${id}\t${(ms / 1000).toFixed(1)} 秒\t${fps.toFixed(1)} フレーム/秒`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
