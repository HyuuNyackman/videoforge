import { describe, expect, it } from "vitest";
import { silentWav, wavDurationMs } from "../../../src/speech/wav.js";
import { GAP_MS, LEAD_MS, TAIL_MS, concatNarration, timingFromDurations } from "./audio.js";

describe("timingFromDurations", () => {
  it("先頭の無音のあとに文を並べ、文のあいだにすき間を空ける", () => {
    const t = timingFromDurations([1000, 2000]);
    expect(t.starts[0]).toBe(Math.round((LEAD_MS / 1000) * 30));
    expect(t.starts[1]).toBe(Math.round(((LEAD_MS + 1000 + GAP_MS) / 1000) * 30));
    expect(t.ends[1]).toBe(Math.round(((LEAD_MS + 1000 + GAP_MS + 2000) / 1000) * 30));
  });
});

describe("concatNarration", () => {
  it("文の長さの和に、無音を足した長さの WAV になる", () => {
    const wav = concatNarration([silentWav(1000), silentWav(500)]);
    expect(wavDurationMs(wav)).toBe(LEAD_MS + 1000 + GAP_MS + 500 + TAIL_MS);
  });
});
