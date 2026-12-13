// 見た目の方針のモックを描く。本番の描画とは別の、設計のための仮のコード。
//
//   pnpm tsx scripts/mock/render.ts            静止画を runs/mock/stills/ に書く
//   pnpm tsx scripts/mock/render.ts --bench    10 秒の場面を描き、見た目ごとの描画の時間を比べる
import { copyFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

const ENTRY = fileURLToPath(new URL("./entry.ts", import.meta.url));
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

async function main() {
  const { values } = parseArgs({
    options: {
      bench: { type: "boolean", default: false },
      concurrency: { type: "string" },
    },
  });
  const publicDir = join(WORK_DIR, "public");
  await mkdir(publicDir, { recursive: true });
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
  const benchUrl = await bundle({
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
