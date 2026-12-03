// パターン 1 つを、動画の Composition にする。render-video.ts が作る入口から呼ぶ。
import type { ComponentType } from "react";
import { AbsoluteFill, Composition, Sequence, useCurrentFrame } from "remotion";
import { loadFont } from "../../src/render/remotion/font.js";
import { FONT_FAMILY } from "../../src/render/remotion/style.js";
import { HOOK } from "./content.js";
import { loadMockFonts } from "./fonts.js";
import type { MockPattern } from "./pattern.js";
import { BULLETS } from "./video-content.js";
import { VIDEO_COMPOSITION_ID, type MockVideo } from "./video.js";
import { BULLETS_START, VIDEO_FPS, VIDEO_FRAMES, coverAt } from "./video-timeline.js";

/** パターンと動画の部品から、15 秒の Root を返す。入口で `registerRoot` に渡す */
export function videoRoot(pattern: MockPattern, video: MockVideo): ComponentType {
  loadFont();
  loadMockFonts(pattern.fonts ?? []);
  const { Scene } = pattern;
  const { Bullets, Cover } = video;

  const Main: ComponentType = () => {
    // 覆いは全体のフレームで決める。冒頭と箇条書きは、それぞれの Sequence の中でフレームを 0 から数える
    const cover = coverAt(useCurrentFrame());
    return (
      <AbsoluteFill style={{ fontFamily: FONT_FAMILY, background: "#000" }}>
        <Sequence durationInFrames={BULLETS_START}>
          <Scene content={HOOK} />
        </Sequence>
        <Sequence from={BULLETS_START}>
          <Bullets content={BULLETS} />
        </Sequence>
        <Cover cover={cover} />
      </AbsoluteFill>
    );
  };

  return () => (
    <Composition
      id={VIDEO_COMPOSITION_ID}
      component={Main}
      width={1920}
      height={1080}
      fps={VIDEO_FPS}
      durationInFrames={VIDEO_FRAMES}
    />
  );
}
