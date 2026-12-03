import { loadRenderInput } from "./input.js";
import type { BgmSettings } from "./bgm.js";
import type { SfxSettings } from "./sfx.js";
import type { RenderInput } from "./schema.js";

/** 出力のディレクトリの中のファイル名 */
export const LANDSCAPE_FILE = "landscape.mp4";
export const SHORTS_FILE = "shorts.mp4";
export const THUMBNAIL_FILE = "thumbnail.png";

/**
 * 描画の実装。入力と出力のディレクトリだけを受け取り、`outDir` に
 * `landscape.mp4`、(入力に Shorts があれば) `shorts.mp4`、`thumbnail.png` を書く。
 */
export type RenderFn = (args: {
  input: RenderInput;
  inputDir: string;
  outDir: string;
  log: (message: string) => void;
}) => Promise<void>;

/** 描画の中身が入るまでの仮の実装。 */
export const renderNotImplemented: RenderFn = async () => {
  throw new Error("描画はまだ実装されていません (入力の検査までは済みました)");
};

/** `vf render` の本体。入力を検査してから描画の実装に渡す。 */
export async function renderCommand(
  args: {
    inputDir: string;
    outDir: string;
    bgm?: BgmSettings;
    sfx?: SfxSettings;
    log: (message: string) => void;
  },
  render: RenderFn = renderNotImplemented,
): Promise<void> {
  const input = await loadRenderInput(args.inputDir, args.bgm, args.sfx);
  args.log(
    `入力を確認しました: 横 ${input.landscape.segments.length} 区間` +
      (input.shorts ? `、Shorts ${input.shorts.segments.length} 区間` : "、Shorts なし") +
      (input.bgm ? "、BGM あり" : "、BGM なし") +
      (input.sfx ? "、効果音あり" : "、効果音なし"),
  );
  await render({ input, inputDir: args.inputDir, outDir: args.outDir, log: args.log });
}
