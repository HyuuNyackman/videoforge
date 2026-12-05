import { describe, expect, it } from "vitest";
import { resolveMechanisms } from "./mechanism.js";
import { mechanismTiming } from "./mechanism-timing.js";
import { AUTH, TRAINING } from "./mechanism-testing.js";
import { Scene, type MechanismVisual } from "./scene.js";
import { sceneEvents, timelineSceneEvents } from "./scene-timing.js";
import { buildSfxCues, SFX_MAX_CUES, speechFrameRanges } from "./sfx.js";
import { Timeline } from "./schema.js";

const visualsOf = (fixture: typeof AUTH, lines: string[]): MechanismVisual[] => {
  const scenes = new Map(
    lines.map((id, i) => [
      id,
      Scene.parse({
        component: "mechanism",
        lineId: id,
        actors: i === 0 ? fixture.actors : [],
        steps: i === 0 ? fixture.steps : [],
      }),
    ]),
  );
  const { visuals } = resolveMechanisms(lines, scenes);
  return lines.map((id) => visuals.get(id)!);
};

describe("mechanismTiming: 手順の時刻の割り当て", () => {
  const [v1, v2, v3] = visualsOf(AUTH, ["b1", "b2", "b3"]) as [
    MechanismVisual,
    MechanismVisual,
    MechanismVisual,
  ];

  it("その文の手順だけが動き、前の文の手順は終わり、あとの文の手順はまだ", () => {
    const t = mechanismTiming(v2, 150);
    expect(t.steps.map((s) => s.phase)).toEqual(["done", "done", "now", "now", "later", "later"]);
    expect(t.steps[0]!.end).toBeLessThan(0);
    expect(t.steps[4]!.start).toBeGreaterThan(150);
  });

  it("文の時刻の中で、順に重ならず、文の終わりより前に終わる", () => {
    for (const v of [v1, v2, v3]) {
      for (const n of [60, 90, 150, 240]) {
        const now = mechanismTiming(v, n).steps.filter((s) => s.phase === "now");
        expect(now).toHaveLength(2);
        now.forEach((s) => {
          expect(s.start).toBeGreaterThanOrEqual(0);
          expect(s.end).toBeGreaterThan(s.start);
          expect(s.end).toBeLessThanOrEqual(n);
        });
        expect(now[1]!.start).toBeGreaterThanOrEqual(now[0]!.start);
        expect(now[1]!.start).toBeGreaterThanOrEqual(now[0]!.end - 1);
      }
    }
  });

  it("図の始まりの文は、ものが順に現れてから手順が動く。続きの文は、ものが最初から出ている", () => {
    const first = mechanismTiming(v1, 150);
    expect(first.actors).toEqual([2, 8, 14, 20]);
    expect(first.steps[0]!.start).toBeGreaterThan(first.actors[3]!);
    expect(mechanismTiming(v2, 150).actors.every((a) => a < 0)).toBe(true);
  });
});

describe("仕組みの動きのイベント", () => {
  const [v1, v2] = visualsOf(AUTH, ["b1", "b2", "b3"]) as [MechanismVisual, MechanismVisual];

  it("手順ごとに 1 つのイベントが、その手順の動きの中で出る", () => {
    const events = sceneEvents(v1, 150);
    const steps = events.filter((e) => e.kind.startsWith("step"));
    expect(steps.map((e) => e.kind)).toEqual(["stepSend", "stepSend"]);
    const t = mechanismTiming(v1, 150);
    steps.forEach((e, i) => {
      expect(e.frame).toBeGreaterThanOrEqual(t.steps[i]!.start);
      expect(e.frame).toBeLessThanOrEqual(t.steps[i]!.end);
    });
    expect(events[0]).toEqual({ frame: 0, kind: "sceneStart" });
  });

  it("続きの文は、場面の切り替えとものの出現を鳴らさない", () => {
    const kinds = sceneEvents(v2, 150).map((e) => e.kind);
    expect(kinds).toEqual(["stepSend", "stepTransform"]);
  });

  it("全体のイベントは動画の先頭からのフレームで、効果音の件数は上限のまま", () => {
    const lines = ["b1", "b2", "b3"];
    const vs = visualsOf(AUTH, lines);
    let cursor = 0;
    const timeline = Timeline.parse({
      durationMs: 3 * 5000,
      segments: vs.map((visual, i) => {
        const startMs = cursor;
        cursor += 5000;
        return {
          id: lines[i],
          visual,
          startMs,
          durationMs: 5000,
          lines: [{ id: lines[i], text: "文", startMs, durationMs: 5000 }],
        };
      }),
    });
    const events = timelineSceneEvents(timeline);
    expect(events.filter((e) => e.kind.startsWith("step"))).toHaveLength(6);
    const cues = buildSfxCues(events, speechFrameRanges(timeline), {
      enabled: true,
      volume: 0.25,
      duck: 0.5,
    });
    expect(cues.length).toBeLessThanOrEqual(SFX_MAX_CUES);
    expect(cues.map((c) => c.sound)).toContain("glitch");
    // 手順のイベントはすべて、鳴らす音を持つ
    for (const kind of new Set(events.map((e) => e.kind))) {
      expect(cues.some((c) => c.kind === kind) || kind === "nodeLit").toBe(true);
    }
  });

  it("repeat も 1 つの手順として 1 つのイベント", () => {
    const steps = [...TRAINING.steps.slice(0, 2), { verb: "repeat" as const, lineId: "a1" }];
    const visual: MechanismVisual = {
      component: "mechanism",
      actors: TRAINING.actors,
      steps,
      lineId: "a1",
    };
    const kinds = sceneEvents(visual, 200)
      .filter((e) => e.kind.startsWith("step"))
      .map((e) => e.kind);
    expect(kinds).toEqual(["stepBroadcast", "stepProcess", "stepRepeat"]);
  });
});
