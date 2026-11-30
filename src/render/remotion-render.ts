import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LANDSCAPE_FILE, SHORTS_FILE, THUMBNAIL_FILE, type RenderFn } from "./render.js";
import { LANDSCAPE_ID, SHORTS_ID, THUMBNAIL_ID } from "./remotion/ids.js";

const ENTRY = fileURLToPath(new URL("./remotion/entry.ts", import.meta.url));

export interface RemotionRenderTimings {
  browserMs: number;
  bundleMs: number;
  /** 横の本編の描画 */
  renderMs: number;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  /** Shorts の描画 (Shorts がなければ無し) */
  shortsRenderMs?: number;
  thumbnailMs: number;
}

export interface RemotionRenderOptions {
  /** 指定しなければ Remotion の既定 */
  concurrency?: number;
  onTimings?: (timings: RemotionRenderTimings) => void;
}

/**
 * Remotion で、横の本編・Shorts・サムネイルを描く。`inputDir` の `audio/` と `bgm/` を
 * 静的ファイルとして配る。Remotion は重いので、使うときまで読み込まない。
 */
export function createRemotionRender(options: RemotionRenderOptions = {}): RenderFn {
  return async ({ input, inputDir, outDir, log }) => {
    const [{ bundle }, { ensureBrowser, renderMedia, renderStill, selectComposition }] =
      await Promise.all([import("@remotion/bundler"), import("@remotion/renderer")]);
    const clock = () => performance.now();
    await mkdir(outDir, { recursive: true });

    const browserStart = clock();
    await ensureBrowser();
    const browserMs = Math.round(clock() - browserStart);

    log("バンドルします");
    const bundleStart = clock();
    const serveUrl = await bundle({
      entryPoint: ENTRY,
      publicDir: inputDir,
      // 相対 import は NodeNext のため `.js` で書いてあるので、`.ts`・`.tsx` を探せるようにする
      webpackOverride: (config) => ({
        ...config,
        resolve: {
          ...config.resolve,
          extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".tsx", ".js"] },
        },
      }),
    });
    const bundleMs = Math.round(clock() - bundleStart);

    const inputProps = { input };
    const renderVideo = async (id: string, file: string) => {
      const composition = await selectComposition({ serveUrl, id, inputProps });
      log(
        `${file} を描画します: ${composition.width}x${composition.height} ${composition.durationInFrames} フレーム`,
      );
      const start = clock();
      let lastPercent = -1;
      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        outputLocation: join(outDir, file),
        inputProps,
        ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
        onProgress: ({ progress }) => {
          const percent = Math.floor(progress * 10) * 10;
          if (percent !== lastPercent) {
            lastPercent = percent;
            log(`  ${file} ${percent}%`);
          }
        },
      });
      return { composition, ms: Math.round(clock() - start) };
    };

    const landscape = await renderVideo(LANDSCAPE_ID, LANDSCAPE_FILE);
    const shorts = input.shorts ? await renderVideo(SHORTS_ID, SHORTS_FILE) : undefined;

    const stillStart = clock();
    const still = await selectComposition({ serveUrl, id: THUMBNAIL_ID, inputProps });
    await renderStill({
      composition: still,
      serveUrl,
      output: join(outDir, THUMBNAIL_FILE),
      inputProps,
      imageFormat: "png",
    });
    const thumbnailMs = Math.round(clock() - stillStart);

    options.onTimings?.({
      browserMs,
      bundleMs,
      renderMs: landscape.ms,
      width: landscape.composition.width,
      height: landscape.composition.height,
      fps: landscape.composition.fps,
      durationInFrames: landscape.composition.durationInFrames,
      ...(shorts ? { shortsRenderMs: shorts.ms } : {}),
      thumbnailMs,
    });
  };
}
