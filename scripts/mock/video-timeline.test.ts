import { describe, expect, it } from "vitest";
import {
  BULLETS_START,
  FOCUS_START,
  SWITCH_END,
  SWITCH_PEAK,
  SWITCH_START,
  VIDEO_FRAMES,
  coverAt,
  focusAmount,
  focusIndex,
} from "./video-timeline.js";

describe("動画の時間割", () => {
  it("全体は 15 秒 (30fps)、箇条書きは切り替えの一番濃いところから始まる", () => {
    expect(VIDEO_FRAMES).toBe(450);
    expect(BULLETS_START).toBe(6.5 * 30);
  });

  it("覆いは切り替えの間だけ、6.5 秒で一番濃くなる", () => {
    expect(coverAt(0)).toBe(0);
    expect(coverAt(SWITCH_START)).toBe(0);
    expect(coverAt(SWITCH_PEAK)).toBe(1);
    expect(coverAt(SWITCH_END)).toBe(0);
    expect(coverAt(SWITCH_END + 50)).toBe(0);
    expect(coverAt((SWITCH_START + SWITCH_PEAK) / 2)).toBeCloseTo(0.5);
  });

  it("強調は項目の順に移り、最初は無い", () => {
    expect(focusIndex(0)).toBe(-1);
    expect(focusIndex(FOCUS_START[0])).toBe(0);
    expect(focusIndex(FOCUS_START[1] - 1)).toBe(0);
    expect(focusIndex(FOCUS_START[1])).toBe(1);
    expect(focusIndex(FOCUS_START[2])).toBe(2);
    expect(focusIndex(VIDEO_FRAMES)).toBe(2);
  });

  it("項目の強調は 0〜1 の中で、区間の外では 0", () => {
    expect(focusAmount(0, 0)).toBe(0);
    expect(focusAmount(FOCUS_START[0] + 10, 0)).toBe(1);
    expect(focusAmount(FOCUS_START[1] + 100, 0)).toBe(0);
    expect(focusAmount(FOCUS_START[1] + 20, 1)).toBe(1);
    const mid = focusAmount(FOCUS_START[1] - 5, 0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});
