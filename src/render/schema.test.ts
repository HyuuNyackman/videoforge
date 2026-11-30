import { describe, expect, it } from "vitest";
import { audioLineIds, RenderInput } from "./schema.js";

const line = (id: string, startMs: number, durationMs = 1000) => ({
  id,
  text: `セリフ ${id}`,
  startMs,
  durationMs,
});

function valid() {
  return {
    schemaVersion: 1,
    theme: "dark",
    topic: {
      kind: "repo",
      title: "owner/repo",
      description: "説明",
      facts: [{ label: "星", value: "1,234" }],
    },
    landscape: {
      durationMs: 5000,
      segments: [
        {
          id: "s1",
          heading: "はじめに",
          visual: { component: "title", heading: "見出し" },
          startMs: 0,
          durationMs: 2500,
          lines: [line("s1-l1", 0), line("s1-l2", 1250)],
        },
        {
          id: "s2",
          visual: { component: "repoCard" },
          startMs: 2500,
          durationMs: 2000,
          lines: [line("s2-l1", 2500, 2000)],
        },
      ],
    },
    shorts: {
      durationMs: 2000,
      segments: [{ id: "hook", startMs: 0, durationMs: 2000, lines: [line("h1", 0, 2000)] }],
    },
    bgm: { file: "calm.mp3", volume: 0.2 },
  };
}

describe("RenderInput", () => {
  it("正しい入力が通る", () => {
    const input = RenderInput.parse(valid());
    expect(audioLineIds(input)).toEqual(["s1-l1", "s1-l2", "s2-l1", "h1"]);
  });

  it("Shorts と BGM は無くてよい", () => {
    const rest: Record<string, unknown> = valid();
    delete rest.shorts;
    delete rest.bgm;
    expect(RenderInput.safeParse(rest).success).toBe(true);
  });

  it.each(["schemaVersion", "theme", "topic", "landscape"])("%s が欠けると落ちる", (key) => {
    const input: Record<string, unknown> = valid();
    delete input[key];
    expect(RenderInput.safeParse(input).success).toBe(false);
  });

  it("型違いが落ちる", () => {
    const a = valid();
    (a.landscape.segments[0]!.lines[0] as { startMs: unknown }).startMs = "0";
    expect(RenderInput.safeParse(a).success).toBe(false);
    const b = valid();
    (b.bgm as { volume: unknown }).volume = 2;
    expect(RenderInput.safeParse(b).success).toBe(false);
    const c = valid();
    (c.topic as { kind: unknown }).kind = "video";
    expect(RenderInput.safeParse(c).success).toBe(false);
    const d = valid();
    (d.landscape.segments[0] as { visual: unknown }).visual = { component: "nope" };
    expect(RenderInput.safeParse(d).success).toBe(false);
  });

  it("パスの区切りを含む id・BGM のファイル名は落ちる", () => {
    const a = valid();
    a.landscape.segments[0]!.lines[0]!.id = "../x";
    expect(RenderInput.safeParse(a).success).toBe(false);
    const b = valid();
    b.bgm.file = "../calm.mp3";
    expect(RenderInput.safeParse(b).success).toBe(false);
  });

  it("タイムラインの矛盾が落ちる", () => {
    const overlap = valid();
    overlap.landscape.segments[1]!.startMs = 2000;
    expect(RenderInput.safeParse(overlap).success).toBe(false);

    const over = valid();
    over.landscape.durationMs = 4000;
    expect(RenderInput.safeParse(over).success).toBe(false);

    const lineOut = valid();
    lineOut.landscape.segments[0]!.lines[1]!.durationMs = 5000;
    expect(RenderInput.safeParse(lineOut).success).toBe(false);

    const dup = valid();
    dup.landscape.segments[1]!.lines[0]!.id = "s1-l1";
    expect(RenderInput.safeParse(dup).success).toBe(false);

    // Shorts は本編の音声を使い回すので、横と同じ id は許す
    const reuse = valid();
    reuse.shorts.segments[0]!.lines[0]!.id = "s1-l1";
    expect(RenderInput.safeParse(reuse).success).toBe(true);
  });
});
