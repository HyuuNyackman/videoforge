import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Timeline } from "./schema.js";
import type { TimelineSceneEvent } from "./scene-timing.js";
import { timelineSceneEvents } from "./scene-timing.js";
import {
  DEFAULT_SFX_DUCK,
  DEFAULT_SFX_VOLUME,
  SFX_MIN_GAP_SEC,
  SFX_NAMES,
  SFX_SECONDS,
  TICK_MAX,
  buildSfxCues,
  chooseSfx,
  describeSfxCues,
  speechFrameRanges,
} from "./sfx.js";

const on = { enabled: true, volume: DEFAULT_SFX_VOLUME, duck: DEFAULT_SFX_DUCK };
const ev = (
  frame: number,
  kind: TimelineSceneEvent["kind"],
  segmentId = "a",
): TimelineSceneEvent => ({ frame, kind, segmentId });

describe("効果音を鳴らす時刻の一覧", () => {
  it("動きのイベントを、決めた音に対応させる。音のない動きは鳴らさない", () => {
    const cues = buildSfxCues(
      [
        ev(0, "sceneStart"),
        ev(10, "chip"),
        ev(20, "nodeLit"),
        ev(40, "titleGlitch"),
        ev(60, "particleArrive"),
        ev(80, "reject"),
        ev(100, "merge"),
        ev(120, "chip"),
        ev(140, "question"),
      ],
      [],
      on,
    );
    expect(cues.map((c) => [c.frame, c.sound])).toEqual([
      [0, "swish"],
      [20, "pop"],
      [40, "glitch"],
      [60, "ping"],
      [80, "thud"],
      [100, "chime"],
    ]);
  });

  it("数え上がりは、始まりから終わりまでカチカチを並べ、終わりにジャンを鳴らす", () => {
    const cues = buildSfxCues([ev(10, "countStart"), ev(40, "countEnd")], [], on);
    const ticks = cues.filter((c) => c.sound === "tick");
    expect(ticks.map((c) => c.frame)).toEqual([10, 18, 26, 34]);
    expect(cues.at(-1)).toMatchObject({ frame: 40, sound: "finale" });
  });

  it("数え上がりが長くても、カチカチの数には上限がある", () => {
    const cues = buildSfxCues([ev(0, "countStart"), ev(900, "countEnd")], [], on);
    expect(cues.filter((c) => c.sound === "tick")).toHaveLength(TICK_MAX);
  });

  it("終わりの無い数え上がりは、カチカチを鳴らさない", () => {
    expect(buildSfxCues([ev(0, "countStart")], [], on)).toEqual([]);
  });

  it("届く音は、最短 0.6 秒あけて間引く。別の音は間引かない", () => {
    const arrivals = [0, 3, 7, 8, 14, 15, 30].map((f) => ev(f, "particleArrive"));
    const cues = buildSfxCues([...arrivals, ev(3, "reject")], [], on);
    expect(cues.filter((c) => c.sound === "ping").map((c) => c.frame)).toEqual([0, 30]);
    expect(SFX_MIN_GAP_SEC.ping).toBe(0.6);
    expect(cues.some((c) => c.sound === "thud" && c.frame === 3)).toBe(true);
  });

  it("上限を超えるときは、優先の低い音から落とし、時刻の順は保つ", () => {
    const events = [
      ...Array.from({ length: 10 }, (_, i) => ev(i * 10, "particleArrive")),
      ev(55, "merge"),
      ev(200, "countEnd"),
    ];
    const cues = buildSfxCues(events, [], on, { maxCues: 4 });
    expect(cues).toHaveLength(4);
    expect(cues.map((c) => c.sound).filter((s) => s !== "ping")).toEqual(["chime", "finale"]);
    expect(cues.map((c) => c.frame)).toEqual([...cues.map((c) => c.frame)].sort((a, b) => a - b));
  });

  it("灯る音は場面ごとに最初の 3 個まで、届く音は流れごとに 2 個まで", () => {
    const lit = [0, 1, 2, 3, 4].map((i) => ({ ...ev(i * 20, "nodeLit"), index: i }));
    const other = { ...ev(400, "nodeLit"), segmentId: "other" };
    const arrive = [0, 1, 2, 3].map((p) => ({ ...ev(p * 40, "particleArrive"), index: 14 + p }));
    const cues = buildSfxCues([...lit, other, ...arrive], [], on);
    expect(cues.filter((c) => c.sound === "pop" && c.segmentId !== "other")).toHaveLength(3);
    expect(cues.filter((c) => c.segmentId === "other")).toHaveLength(1);
    expect(cues.filter((c) => c.sound === "ping")).toHaveLength(2);
  });

  it("設定が無効なら、何も鳴らさない", () => {
    expect(buildSfxCues([ev(0, "sceneStart")], [], { ...on, enabled: false })).toEqual([]);
  });

  it("語りが鳴っている間は、音量を下げる。語りの外は基準のまま", () => {
    const cues = buildSfxCues([ev(10, "reject"), ev(100, "reject")], [[0, 60]], on);
    expect(cues[0]!.volume).toBeCloseTo(DEFAULT_SFX_VOLUME * DEFAULT_SFX_DUCK);
    expect(cues[1]!.volume).toBeCloseTo(DEFAULT_SFX_VOLUME);
    expect(cues[1]!.volume).toBeLessThan(0.5);
  });

  it("語りの終わりのフレームは、語りの外", () => {
    const cues = buildSfxCues([ev(60, "reject")], [[0, 60]], on);
    expect(cues[0]!.volume).toBeCloseTo(DEFAULT_SFX_VOLUME);
  });

  it("音量は 0〜1 に収まる", () => {
    const cues = buildSfxCues([ev(0, "reject")], [], { enabled: true, volume: 1, duck: 1 });
    expect(cues[0]!.volume).toBeLessThanOrEqual(1);
    expect(buildSfxCues([ev(0, "reject")], [], { ...on, volume: 0 })[0]!.volume).toBe(0);
  });

  it("一覧を、時刻と音の読める文にする", () => {
    const text = describeSfxCues(buildSfxCues([ev(30, "merge", "seg")], [], on));
    expect(text).toContain("効果音 1 件");
    expect(text).toContain("1.00 s");
    expect(text).toContain("chime");
    expect(text).toContain("seg / merge");
  });
});

describe("設定と入力", () => {
  it("設定が有効なら入力に音量を入れ、無効なら無し", () => {
    expect(chooseSfx(on)).toEqual({ volume: DEFAULT_SFX_VOLUME, duck: DEFAULT_SFX_DUCK });
    expect(chooseSfx({ ...on, enabled: false })).toBeUndefined();
  });

  it("語りの区間を、フレームで取り出す", () => {
    const timeline: Timeline = {
      durationMs: 3000,
      segments: [
        {
          id: "a",
          startMs: 0,
          durationMs: 3000,
          lines: [
            { id: "l1", text: "x", startMs: 0, durationMs: 1000 },
            { id: "l2", text: "y", startMs: 1500, durationMs: 1000 },
          ],
        },
      ],
    };
    expect(speechFrameRanges(timeline)).toEqual([
      [0, 30],
      [45, 75],
    ]);
  });

  it("場面の Shorts のイベントから、場面の切り替えごとに音が付く", () => {
    const line = { id: "l", text: "x", startMs: 0, durationMs: 3000 };
    const timeline: Timeline = {
      durationMs: 3000,
      segments: [
        {
          id: "a",
          startMs: 0,
          durationMs: 3000,
          visual: { component: "outro", question: "どう?" },
          lines: [line],
        },
      ],
    };
    const cues = buildSfxCues(timelineSceneEvents(timeline), speechFrameRanges(timeline), on);
    expect(cues.map((c) => c.sound)).toEqual(["swish", "pop"]);
  });
});

describe("効果音のファイル", () => {
  const wavSeconds = (name: string): number => {
    const buf = readFileSync(new URL(`./remotion/sfx/${name}.wav`, import.meta.url));
    return (buf.byteLength - 44) / 2 / buf.readUInt32LE(24);
  };

  it("すべての音のファイルがあり、長さが決めた値と合う", () => {
    for (const name of SFX_NAMES) {
      expect(wavSeconds(name)).toBeCloseTo(SFX_SECONDS[name], 2);
    }
  });

  it("合計は 1MB に収まる", () => {
    const total = SFX_NAMES.reduce(
      (sum, name) =>
        sum + readFileSync(new URL(`./remotion/sfx/${name}.wav`, import.meta.url)).byteLength,
      0,
    );
    expect(total).toBeLessThan(1024 * 1024);
  });
});
