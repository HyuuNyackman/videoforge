import { createElement as h } from "react";
import { Composition } from "remotion";
import { FPS, HEIGHT, PocComposition, WIDTH, totalFrames } from "./poc-composition.js";
import type { RenderInput } from "../schema.js";

export const COMPOSITION_ID = "PocLandscape";

type Props = { input: RenderInput | null } & Record<string, unknown>;

export function Root() {
  return h(Composition, {
    id: COMPOSITION_ID,
    component: PocComposition as never,
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    // 実際の長さは入力から決まる。bundle の確認用に 1 フレームを置く
    durationInFrames: 1,
    defaultProps: { input: null } as Props,
    calculateMetadata: ({ props }: { props: Record<string, unknown> }) => {
      const { input } = props as Props;
      if (input === null) throw new Error("input が渡されていません");
      return { durationInFrames: totalFrames(input) };
    },
  });
}
