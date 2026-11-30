import { describe, expect, it } from "vitest";
import { sampleLines, sampleScript } from "./sample-script.js";
import { buildRenderInput, LINE_GAP_MS, SEGMENT_TAIL_MS } from "./timeline.js";

const durations = (ms: number) => new Map(sampleLines().map((l) => [l.id, ms]));

describe("sampleScript", () => {
  it("4 分程度の字数 (1,200〜1,700 字) で、台本のスキーマに合う", () => {
    const chars = sampleLines().reduce((n, l) => n + l.text.length, 0);
    expect(chars).toBeGreaterThanOrEqual(1200);
    expect(chars).toBeLessThanOrEqual(1700);
  });
});

describe("buildRenderInput", () => {
  it("時刻が音声の長さと間から決まり、スキーマに合う", () => {
    const input = buildRenderInput(sampleScript, durations(4000));
    const first = input.landscape.segments[0]!;
    expect(first.lines[0]).toMatchObject({ startMs: 0, durationMs: 4000 });
    expect(first.lines[1]!.startMs).toBe(4000 + LINE_GAP_MS);
    expect(first.durationMs).toBe(
      first.lines.length * (4000 + LINE_GAP_MS) + SEGMENT_TAIL_MS - LINE_GAP_MS,
    );
    const last = input.landscape.segments.at(-1)!;
    expect(input.landscape.durationMs).toBe(last.startMs + last.durationMs);
    expect(input.shorts).toBeUndefined();
  });

  it("音声の長さが足りないとエラー", () => {
    const d = durations(1000);
    d.delete("s1-l1");
    expect(() => buildRenderInput(sampleScript, d)).toThrow("s1-l1");
  });
});
