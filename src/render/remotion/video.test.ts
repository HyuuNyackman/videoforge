import { describe, expect, it } from "vitest";
import type { RenderInput } from "../schema.js";
import { durationFor, timelineOf } from "./video.js";

const line = (id: string, startMs: number, durationMs: number) => ({
  id,
  text: id,
  startMs,
  durationMs,
});

const input: RenderInput = {
  schemaVersion: 1,
  theme: "auto",
  topic: { kind: "repo", title: "a/b", facts: [] },
  landscape: {
    durationMs: 4000,
    segments: [{ id: "s", startMs: 0, durationMs: 4000, lines: [line("l", 0, 4000)] }],
  },
  shorts: {
    durationMs: 2000,
    segments: [{ id: "h", startMs: 0, durationMs: 2000, lines: [line("h", 0, 2000)] }],
  },
};

describe("Composition の長さ", () => {
  it("横と Shorts それぞれ、入力のタイムラインから決まる", () => {
    expect(durationFor(input, "landscape")).toBe(120);
    expect(durationFor(input, "shorts")).toBe(60);
  });

  it("Shorts がない入力で Shorts を求めるとエラー", () => {
    const rest = structuredClone(input);
    delete rest.shorts;
    expect(() => timelineOf(rest, "shorts")).toThrow("Shorts");
  });
});
