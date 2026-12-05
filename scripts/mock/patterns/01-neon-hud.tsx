// パターン 1: ネオン HUD (基準)。見た目の方針のモックの冒頭の場面を、そのまま使う。
// 背景・枠・字幕の部品は ../parts.tsx、色は ../tokens.ts の cyan。
import { NEON_THEMES } from "../tokens.js";
import { HookScene } from "../scenes.js";
import type { MockPattern } from "../pattern.js";

const theme = NEON_THEMES.cyan!;

export const pattern: MockPattern = {
  id: "01-neon-hud",
  name: "ネオン HUD",
  Scene: ({ content }) => <HookScene theme={theme} content={content} />,
};
