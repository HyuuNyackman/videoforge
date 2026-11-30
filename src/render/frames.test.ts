import { describe, expect, it } from "vitest";
import { FPS, lineSpanInSegment, msToFrame, spanFrames, timelineFrames } from "./frames.js";
import type { Timeline } from "./schema.js";

const line = (id: string, startMs: number, durationMs: number) => ({
  id,
  text: id,
  startMs,
  durationMs,
});

const timeline: Timeline = {
  durationMs: 3000,
  segments: [
    { id: "a", startMs: 0, durationMs: 1000, lines: [line("a1", 0, 1000)] },
    {
      id: "b",
      startMs: 1000,
      durationMs: 2000,
      lines: [line("b1", 1100, 500), line("b2", 1700, 300)],
    },
  ],
};

describe("フレームの計算", () => {
  it("ミリ秒をフレームにする", () => {
    expect(FPS).toBe(30);
    expect(msToFrame(1000)).toBe(30);
    expect(msToFrame(1000, 60)).toBe(60);
    expect(msToFrame(16)).toBe(0);
    expect(msToFrame(17)).toBe(1);
  });

  it("続く区間は隙間も重なりもない", () => {
    const a = spanFrames(0, 1017);
    const b = spanFrames(1017, 1000);
    expect(a.from + a.durationInFrames).toBe(b.from);
  });

  it("長さは 1 フレーム以上", () => {
    expect(spanFrames(0, 1).durationInFrames).toBe(1);
  });

  it("全体の長さはタイムラインの長さ", () => {
    expect(timelineFrames(timeline)).toBe(90);
  });

  it("セリフが全体の長さより後ろまであれば、そこまで延ばす", () => {
    const longer: Timeline = {
      ...timeline,
      durationMs: 1000,
      segments: timeline.segments.slice(1),
    };
    expect(timelineFrames(longer)).toBeGreaterThanOrEqual(90);
  });

  it("セリフは区間の先頭からの相対で返る", () => {
    const segment = timeline.segments[1]!;
    expect(lineSpanInSegment(segment, segment.lines[0]!)).toEqual({
      from: 3,
      durationInFrames: 15,
    });
  });
});
