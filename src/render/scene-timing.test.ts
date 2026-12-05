import { describe, expect, it } from "vitest";
import type { RenderVisual, Timeline } from "./schema.js";
import {
  HOOK_FIRST_ITEM,
  HOOK_ITEMS,
  HOOK_READABLE_BY,
  HOOK_VISIBLE_BY,
  counterTiming,
  hasScenes,
  TITLE_GLITCH_FRAMES,
  hookTiming,
  networkTiming,
  outroTiming,
  sceneEvents,
  sceneLeads,
  timelineSceneEvents,
} from "./scene-timing.js";

const item = (label: string) => ({ icon: "server", label });
const hook: Extract<RenderVisual, { component: "hook" }> = {
  component: "hook",
  removed: [item("古い"), item("昔の")],
  lit: [item("a"), item("b"), item("c")],
  title: "題",
};
const network: Extract<RenderVisual, { component: "network" }> = {
  component: "network",
  nodes: [item("中央"), item("a"), item("b")],
  flows: [
    { from: 0, to: 1 },
    { from: 2, to: 0 },
  ],
  reject: true,
  merge: true,
};
const counter: Extract<RenderVisual, { component: "counter" }> = {
  component: "counter",
  value: 12,
  unit: "倍",
  chips: ["a", "b"],
};

const PATTERNS = ["dots", "shield", "speed", "grid", "network", "pipeline", "ai"] as const;
const frames = (events: { frame: number }[]) => events.map((e) => e.frame);
const sorted = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]!);

describe("場面の動きの時刻", () => {
  it("つかみの題は、最初の 0.5 秒以内に見え始め、1 秒までに読める (どの表現でも)", () => {
    for (const pattern of PATTERNS) {
      const t = hookTiming(240, pattern);
      expect(t.title).toBeLessThanOrEqual(HOOK_VISIBLE_BY);
      expect(t.title + TITLE_GLITCH_FRAMES).toBeLessThanOrEqual(HOOK_READABLE_BY);
    }
  });

  it("つかみの表現の部品は、題のグリッチの終わり近くから、6 フレーム以上あけて 1 つずつ出る", () => {
    for (const pattern of PATTERNS) {
      const t = hookTiming(240, pattern);
      expect(t.items).toHaveLength(HOOK_ITEMS[pattern]);
      expect(t.items[0]).toBe(HOOK_FIRST_ITEM);
      t.items.forEach((at, i) => {
        if (i > 0) expect(at - t.items[i - 1]!).toBeGreaterThanOrEqual(6);
      });
    }
  });

  it("締めは、題の言葉だけ", () => {
    expect(Object.keys(outroTiming(240))).toEqual(["title"]);
    expect(sceneLeads({ component: "outro", question: "?", title: "題" }, 240)).toHaveLength(1);
  });

  it("つながりは、節点が現れてから流れ、弾く・合わせるは流れのあと", () => {
    const t = networkTiming(network, 240);
    expect(Math.min(...t.flowStart)).toBeGreaterThan(Math.max(...t.nodes));
    expect(t.rejectFlow).toBe(1);
    expect(t.rejects.length).toBe(t.particles[1]);
    expect(t.merge).toBeGreaterThan(t.mergeStart!);
    expect(t.mergeStart!).toBeGreaterThan(Math.max(...t.flowStart));
  });

  it("弾く・合わせるを指定しなければ、その時刻はない", () => {
    const t = networkTiming({ ...network, reject: undefined, merge: undefined }, 240);
    expect(t.rejects).toEqual([]);
    expect(t.merge).toBeUndefined();
  });

  it("数え上がりが終わってから、チップが順に出る", () => {
    const t = counterTiming(counter, 120);
    expect(t.countEnd).toBeGreaterThan(t.countStart);
    expect(t.chips[0]).toBeGreaterThan(t.countEnd);
    expect(t.chips[1]).toBeGreaterThan(t.chips[0]!);
  });

  it("動きが短い文でも、時刻は先頭より後ろで、順に並ぶ", () => {
    for (const visual of [hook, network, counter]) {
      const events = sceneEvents(visual, 30);
      expect(events[0]).toEqual({ frame: 0, kind: "sceneStart" });
      expect(frames(events).every((f) => f >= 0)).toBe(true);
      expect(sorted(frames(events))).toBe(true);
    }
  });
});

describe("動きのイベント", () => {
  it("場面ごとに、決まった種類のイベントが出る", () => {
    const kinds = (v: RenderVisual) => new Set(sceneEvents(v, 240).map((e) => e.kind));
    // 題材の表現がないつかみ (輪が広がる) は、題のグリッチと輪の部品が 1 つ
    expect(kinds(hook)).toEqual(new Set(["sceneStart", "titleGlitch", "nodeLit"]));
    // 題材の表現 (つながりなら、節点が順に灯り、最後に中央が合わさる)
    expect(kinds({ ...hook, pattern: "network" })).toEqual(
      new Set(["sceneStart", "titleGlitch", "nodeLit", "merge"]),
    );
    expect(kinds(network)).toEqual(
      new Set(["sceneStart", "nodeLit", "particleArrive", "reject", "merge"]),
    );
    expect(kinds(counter)).toEqual(new Set(["sceneStart", "countStart", "countEnd", "chip"]));
    expect(kinds({ component: "outro", question: "?", title: "題" })).toEqual(
      new Set(["sceneStart", "question"]),
    );
  });

  it("弾かれる流れの粒は、届くイベントには入らない", () => {
    const events = sceneEvents(network, 240).filter((e) => e.kind === "particleArrive");
    const t = networkTiming(network, 240);
    expect(events).toHaveLength(t.particles[0]!);
  });

  it("Shorts 全体のイベントは、動画の先頭からのフレームで、区間の始まりごとに場面の切り替えが入る", () => {
    const line = (id: string, startMs: number) => ({
      id,
      text: id,
      startMs,
      durationMs: 3000,
    });
    const timeline: Timeline = {
      durationMs: 6150,
      segments: [
        { id: "a", visual: hook, startMs: 0, durationMs: 3000, lines: [line("a", 0)] },
        { id: "b", visual: counter, startMs: 3150, durationMs: 3000, lines: [line("b", 3150)] },
      ],
    };
    const events = timelineSceneEvents(timeline);
    const starts = events.filter((e) => e.kind === "sceneStart");
    expect(starts.map((e) => [e.segmentId, e.frame])).toEqual([
      ["a", 0],
      ["b", 95],
    ]);
    expect(sorted(frames(events))).toBe(true);
    expect(events.find((e) => e.kind === "countEnd")!.frame).toBeGreaterThan(95);
    expect(hasScenes(timeline)).toBe(true);
    expect(
      hasScenes({ ...timeline, segments: [{ ...timeline.segments[0]!, visual: undefined }] }),
    ).toBe(false);
  });
});
