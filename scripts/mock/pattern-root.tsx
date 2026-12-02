// パターン 1 つを、1920×1080 の Composition にする。render.ts が作る入口から呼ぶ。
import type { ComponentType } from "react";
import { AbsoluteFill, Composition } from "remotion";
import { loadFont } from "../../src/render/remotion/font.js";
import { FONT_FAMILY } from "../../src/render/remotion/style.js";
import { HOOK } from "./content.js";
import { loadMockFonts } from "./fonts.js";
import { DEFAULT_STILL_FRAME, PATTERN_COMPOSITION_ID, type MockPattern } from "./pattern.js";

/** フォントを読み込み始め、パターン 1 つの Root を返す。入口で `registerRoot` に渡す */
export function patternRoot(pattern: MockPattern): ComponentType {
  loadFont();
  loadMockFonts(pattern.fonts ?? []);
  const { Scene } = pattern;
  // `stillFrame` は描画に使わない。render.ts が、静止画にするフレームを読むためのもの
  const Still: ComponentType<{ stillFrame: number }> = () => (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY }}>
      <Scene content={HOOK} />
    </AbsoluteFill>
  );
  return () => (
    <Composition
      id={PATTERN_COMPOSITION_ID}
      component={Still}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={300}
      defaultProps={{ stillFrame: pattern.frame ?? DEFAULT_STILL_FRAME }}
    />
  );
}
