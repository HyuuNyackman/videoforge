import { describe, expect, it } from "vitest";
import { CJK_SHIFT_EM, LATIN_SHIFT_EM, opticalShiftEm } from "./optical.js";

describe("枠の中の文字の上下の補正", () => {
  it("英数字だけの文字は英字用、日本語を含む文字は日本語用の補正", () => {
    expect(opticalShiftEm("CrowdGPT")).toBe(LATIN_SHIFT_EM);
    expect(opticalShiftEm("658,000,000")).toBe(LATIN_SHIFT_EM);
    expect(opticalShiftEm("分散学習")).toBe(CJK_SHIFT_EM);
    expect(opticalShiftEm("AIの分散学習")).toBe(CJK_SHIFT_EM);
    expect(opticalShiftEm("カタカナ")).toBe(CJK_SHIFT_EM);
  });

  it("補正は、字を上へ寄せる向き (負) で、字の大きさの 1 割より小さい", () => {
    for (const shift of [LATIN_SHIFT_EM, CJK_SHIFT_EM]) {
      expect(shift).toBeLessThanOrEqual(0);
      expect(shift).toBeGreaterThan(-0.1);
    }
  });
});
