import { fileURLToPath } from "node:url";
import type { RenderFn } from "./render.js";

const ENTRY = fileURLToPath(new URL("./remotion/entry.ts", import.meta.url));

export interface RemotionRenderTimings {
  browserMs: number;
  bundleMs: number;
  renderMs: number;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export interface RemotionRenderOptions {
  /** 指定しなければ Remotion の既定 */
  concurrency?: number;
  onTimings?: (timings: RemotionRenderTimings) => void;
}

/**
 * Remotion で 1 本の mp4 を描く。`inputDir` の `audio/` を静的ファイルとして配る。
 * Remotion は重いので、使うときまで読み込まない。
 */
export function createRemotionRender(options: RemotionRenderOptions = {}): RenderFn {
  return async ({ input, inputDir, outPath, log }) => {
    const [{ bundle }, { ensureBrowser, renderMedia, selectComposition }, { COMPOSITION_ID }] =
      await Promise.all([
        import("@remotion/bundler"),
        import("@remotion/renderer"),
        import("./remotion/root.js"),
      ]);
    const clock = () => performance.now();

    const browserStart = clock();
    await ensureBrowser();
    const browserMs = Math.round(clock() - browserStart);

    log("バンドルします");
    const bundleStart = clock();
    const serveUrl = await bundle({
      entryPoint: ENTRY,
      publicDir: inputDir,
      // 相対 import は NodeNext のため `.js` で書いてあるので、`.ts` を探せるようにする
      webpackOverride: (config) => ({
        ...config,
        resolve: {
          ...config.resolve,
          extensionAlias: { ...config.resolve?.extensionAlias, ".js": [".ts", ".js"] },
        },
      }),
    });
    const bundleMs = Math.round(clock() - bundleStart);

    const inputProps = { input };
    const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps });
    log(
      `描画します: ${composition.width}x${composition.height} ${composition.durationInFrames} フレーム`,
    );
    const renderStart = clock();
    let lastPercent = -1;
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      outputLocation: outPath,
      inputProps,
      ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
      onProgress: ({ progress }) => {
        const percent = Math.floor(progress * 10) * 10;
        if (percent !== lastPercent) {
          lastPercent = percent;
          log(`  描画 ${percent}%`);
        }
      },
    });
    options.onTimings?.({
      browserMs,
      bundleMs,
      renderMs: Math.round(clock() - renderStart),
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      durationInFrames: composition.durationInFrames,
    });
  };
}
