import { join } from "node:path";
import type { StageDefinition } from "../core/runner.js";
import {
  LANDSCAPE_FILE,
  THUMBNAIL_FILE,
  createRemotionRender,
  renderCommand,
  type RenderFn,
} from "../render/index.js";

export const RENDER_INPUT_DIR = "render-input";
export const RENDER_OUT_DIR = "out";

/**
 * `render` の段階: `render-input/` だけを読み、`out/` に横の本編 (`landscape.mp4`)、
 * Shorts (`shorts.mp4`、入力にあるときだけ)、サムネイル (`thumbnail.png`) を書く。
 * BGM は設定 (`bgm`)、効果音は設定 (`sfx`) で切り替え、描画の側で重ねる。
 */
export function createRenderStage(render: RenderFn = createRemotionRender()): StageDefinition {
  return {
    name: "render",
    inputs: [RENDER_INPUT_DIR],
    outputs: [join(RENDER_OUT_DIR, LANDSCAPE_FILE), join(RENDER_OUT_DIR, THUMBNAIL_FILE)],
    hashExtra: (ctx) => JSON.stringify([ctx.config.bgm, ctx.config.sfx]),
    run: (ctx) =>
      renderCommand(
        {
          inputDir: join(ctx.runDir, RENDER_INPUT_DIR),
          outDir: join(ctx.runDir, RENDER_OUT_DIR),
          bgm: ctx.config.bgm,
          sfx: ctx.config.sfx,
          log: ctx.log,
        },
        render,
      ),
  };
}
