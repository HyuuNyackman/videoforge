import { describe, expect, it } from "vitest";
import { audioLineIds, RenderInput, RenderVisual } from "./schema.js";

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

describe("場面の型の部品と、テロップ", () => {
  const item = { icon: "server", label: "サーバー" };
  const samples: Record<string, unknown> = {
    hook: { component: "hook", removed: [item], lit: [item], title: "名前" },
    network: {
      component: "network",
      nodes: [item, item],
      flows: [{ from: 0, to: 1, label: "データ", kind: "data" }],
      reject: true,
      merge: true,
    },
    counter: { component: "counter", value: 12.5, unit: "倍", chips: ["a", "b"] },
    outro: { component: "outro", question: "どうですか?" },
    versus: {
      component: "versus",
      left: item,
      right: item,
      rows: [
        { label: "速さ", left: "速い", right: "ふつう", win: "left" },
        { label: "設定", left: "不要", right: "必要" },
      ],
    },
    procedure: { component: "procedure", stages: [item, item] },
    warning: { component: "warning", alerts: [{ label: "鍵を出さない" }], title: "危険" },
  };

  it.each(Object.entries(samples))("%s の例は通る", (_name, sample) => {
    expect(RenderVisual.safeParse(sample).success).toBe(true);
  });

  it.each([
    [
      "節点が多すぎる",
      { ...(samples["network"] as object), nodes: Array.from({ length: 8 }, () => item) },
    ],
    [
      "チップが多すぎる",
      { ...(samples["counter"] as object), chips: ["a", "b", "c", "d", "e", "f"] },
    ],
    [
      "ラベルが長すぎる",
      { ...(samples["hook"] as object), lit: [{ icon: "x", label: "あ".repeat(11) }] },
    ],
    [
      "つかみの補助が多すぎる",
      { ...(samples["hook"] as object), lit: Array.from({ length: 5 }, () => item) },
    ],
    [
      "比べるの行が 1 つだけ",
      { ...(samples["versus"] as object), rows: [{ label: "a", left: "b", right: "c" }] },
    ],
    [
      "比べるの勝ちが左右でない",
      {
        ...(samples["versus"] as object),
        rows: [
          { label: "a", left: "b", right: "c", win: "both" },
          { label: "a", left: "b", right: "c" },
        ],
      },
    ],
    ["手順が 1 段", { component: "procedure", stages: [item] }],
    ["手順が 6 段", { component: "procedure", stages: Array.from({ length: 6 }, () => item) }],
    ["警告の項目がない", { component: "warning", alerts: [] }],
    ["警告の項目が長すぎる", { component: "warning", alerts: [{ label: "あ".repeat(15) }] }],
    ["問いが長すぎる", { component: "outro", question: "あ".repeat(41) }],
    ["数が有限でない", { ...(samples["counter"] as object), value: Number.POSITIVE_INFINITY }],
  ])("上限を超えると通らない: %s", (_name, bad) => {
    expect(RenderVisual.safeParse(bad).success).toBe(false);
  });

  it("セリフにテロップと光らせる語を持て、字幕の帯は切り替えられる", () => {
    const base = {
      schemaVersion: 1,
      theme: "auto",
      topic: { kind: "news", title: "t", facts: [] },
      landscape: {
        durationMs: 1000,
        segments: [
          {
            id: "a",
            visual: samples["outro"],
            startMs: 0,
            durationMs: 1000,
            lines: [
              {
                id: "l",
                text: "語り",
                caption: "要点\n光る",
                highlights: ["光る"],
                startMs: 0,
                durationMs: 1000,
              },
            ],
          },
        ],
      },
    };
    expect(RenderInput.safeParse(base).success).toBe(true);
    expect(RenderInput.safeParse({ ...base, subtitles: false }).success).toBe(true);
    const three = structuredClone(base);
    (three.landscape.segments[0]!.lines[0] as { highlights: string[] }).highlights = [
      "a",
      "b",
      "c",
    ];
    expect(RenderInput.safeParse(three).success).toBe(false);
  });
});
