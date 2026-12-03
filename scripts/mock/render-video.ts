// 見た目のパターンを、15 秒の横の動画にする (1920×1080、30fps、音声なし)。見た目の比較のための仮のコード。
//
//   pnpm tsx scripts/mock/render-video.ts --pattern 01-neon-hud --out runs/pattern-videos/01-neon-hud.mp4
//
// --out を省くと runs/pattern-videos/<パターン>.mp4 に書く。
// 入口 (runs/mock/videos/entry-<パターン>.ts) を書き、そのパターンだけをバンドルして描く。
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { isPatternId, listPatternIds } from "./pattern-files.js";
import { VIDEO_COMPOSITION_ID } from "./video.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const PATTERNS_DIR = join(HERE, "patterns");
const VIDEOS_DIR = join(HERE, "videos");
const ROOT_FILE = join(HERE, "video-root.tsx");
const WORK_DIR = resolve("runs/mock/videos");
const DEFAULT_OUT_DIR = resolve("runs/pattern-videos");

/** import の文字列にする相対パス (`./` から始まり、区切りは `/`、拡張子は `.js`) */
function importPath(fromDir: string, file: string): string {
  const rel = relative(fromDir, file)
    .split(sep)
    .join("/")
    .replace(/\.tsx?$/, ".js");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      pattern: { type: "string" },
      out: { type: "string" },
    },
  });
  const id = values.pattern;
  const available = listPatternIds(await readdir(PATTERNS_DIR));
  if (id === undefined || !isPatternId(id) || !available.includes(id)) {
    throw new Error(
      `--pattern に、scripts/mock/patterns/ にあるパターンを指定してください: ${available.join(", ")}`,
    );
  }
  const out = resolve(values.out ?? join(DEFAULT_OUT_DIR, `${id}.mp4`));

  await mkdir(WORK_DIR, { recursive: true });
  const entry = join(WORK_DIR, `entry-${id}.ts`);
  await writeFile(
    entry,
    [
      `import { registerRoot } from "remotion";`,
      `import { videoRoot } from ${JSON.stringify(importPath(WORK_DIR, ROOT_FILE))};`,
      `import { pattern } from ${JSON.stringify(importPath(WORK_DIR, join(PATTERNS_DIR, `${id}.tsx`)))};`,
      `import { video } from ${JSON.stringify(importPath(WORK_DIR, join(VIDEOS_DIR, `${id}.tsx`)))};`,
      "",
      "registerRoot(videoRoot(pattern, video));",
      "",
    ].join("\n"),
  );

  const publicDir = join(WORK_DIR, "public");
  await mkdir(publicDir, { recursive: true });
  const serveUrl = await bundle({
    entryPoint: entry,
    publicDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".tsx", ".js"] },
      },
    }),
  });
  const composition = await selectComposition({ serveUrl, id: VIDEO_COMPOSITION_ID });

  await mkdir(join(out, ".."), { recursive: true });
  const start = performance.now();
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    outputLocation: out,
    muted: true,
  });
  const seconds = (performance.now() - start) / 1000;
  console.log(`書きました: ${out}`);
  console.log(
    `${id}\t描画 ${seconds.toFixed(1)} 秒\t動画 ${(composition.durationInFrames / composition.fps).toFixed(1)} 秒`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
