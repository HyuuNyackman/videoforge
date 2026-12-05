import { Composition, Still } from "remotion";
import { loadFont } from "../../src/render/remotion/font.js";
import {
  BackgroundOnly,
  BakedScene,
  BloomScene,
  BulletsScene,
  HookScene,
  PlainScene,
  ShortsScene,
  StatScene,
  ThumbIcon,
  ThumbVersus,
} from "./scenes.js";

loadFont();

/** 計測の場面の長さ (10 秒) */
export const BENCH_FRAMES = 300;

const landscape = { width: 1920, height: 1080, fps: 30, durationInFrames: BENCH_FRAMES };

export function MockRoot() {
  return (
    <>
      <Composition id="hook" component={HookScene} {...landscape} />
      <Composition id="bullets" component={BulletsScene} {...landscape} />
      <Composition id="stat" component={StatScene} {...landscape} />
      <Composition
        id="shorts"
        component={ShortsScene}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={BENCH_FRAMES}
      />
      <Composition id="bench-plain" component={PlainScene} {...landscape} />
      <Composition id="bench-bloom" component={BloomScene} {...landscape} />
      <Composition id="bench-baked" component={BakedScene} {...landscape} />
      <Still id="thumb-icon" component={ThumbIcon} width={1280} height={720} />
      <Still id="thumb-versus" component={ThumbVersus} width={1280} height={720} />
      <Still id="background" component={BackgroundOnly} width={1920} height={1080} />
    </>
  );
}
