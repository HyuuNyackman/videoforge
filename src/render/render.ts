import { loadRenderInput } from "./input.js";
import type { RenderInput } from "./schema.js";

/** 描画の実装。入力と出力のパスだけを受け取る。 */
export type RenderFn = (args: {
  input: RenderInput;
  inputDir: string;
  outPath: string;
  log: (message: string) => void;
}) => Promise<void>;

/** 描画の中身が入るまでの仮の実装。 */
export const renderNotImplemented: RenderFn = async () => {
  throw new Error("描画はまだ実装されていません (入力の検査までは済みました)");
};

/** `vf render` の本体。入力を検査してから描画の実装に渡す。 */
export async function renderCommand(
  args: { inputDir: string; outPath: string; log: (message: string) => void },
  render: RenderFn = renderNotImplemented,
): Promise<void> {
  const input = await loadRenderInput(args.inputDir);
  args.log(
    `入力を確認しました: 横 ${input.landscape.segments.length} 区間` +
      (input.shorts ? `、Shorts ${input.shorts.segments.length} 区間` : "、Shorts なし"),
  );
  await render({ input, ...args });
}
