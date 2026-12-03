import chime from "./sfx/chime.wav";
import finale from "./sfx/finale.wav";
import glitch from "./sfx/glitch.wav";
import ping from "./sfx/ping.wav";
import pop from "./sfx/pop.wav";
import swish from "./sfx/swish.wav";
import thud from "./sfx/thud.wav";
import tick from "./sfx/tick.wav";
import type { SfxName } from "../sfx.js";

/** 効果音のファイルの URL。Remotion の bundler が、ファイルを配る URL にする */
export const SFX_URLS: Record<SfxName, string> = {
  swish,
  glitch,
  pop,
  ping,
  thud,
  chime,
  tick,
  finale,
};
