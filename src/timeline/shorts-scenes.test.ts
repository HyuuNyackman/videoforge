import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { captionLength } from "../render/caption.js";
import { RenderInput } from "../render/schema.js";
import { timelineSceneEvents } from "../render/scene-timing.js";
import { fixtureScript } from "../script/fixture.js";
import { normalizeScenes } from "../script/scene.js";
import { buildShorts } from "./build.js";

const gaps = { lineMs: 150, sectionMs: 400 };

function durations(script: Script, ms = 3000): Map<string, number> {
  const ids = [
    ...script.sections.flatMap((s) => s.lines.map((l) => l.id)),
    script.shorts.hook.id,
    script.shorts.outro.id,
  ];
  return new Map(ids.map((id) => [id, ms]));
}

describe("buildShorts (場面)", () => {
  const base = fixtureScript("sample"); // Shorts は s3・s4 の 2 節 + hook・outro

  it("場面がない台本は、今までどおり節ごとの区間で、テロップは付かない", () => {
    const { timeline } = buildShorts(base, durations(base), gaps, 60_000);
    expect(timeline!.segments.map((s) => s.id)).toEqual([
      "shorts-hook",
      "s3",
      "s4",
      "shorts-outro",
    ]);
    expect(timeline!.segments.every((s) => s.lines.every((l) => l.caption === undefined))).toBe(
      true,
    );
  });

  it("場面があると、語りの文ごとの区間になり、場面とテロップが付く。要点は箇条書きになる", () => {
    const script: Script = {
      ...base,
      shorts: {
        ...base.shorts,
        scenes: [
          {
            lineIds: ["sh-hook"],
            component: "outro",
            question: "問い",
            captions: [{ caption: "つかみの要点", highlights: ["要点"] }],
          },
          {
            lineIds: ["s3-l1"],
            component: "points",
            items: ["a", "b"],
            captions: [{ caption: "使いどころ" }],
          },
        ],
      },
    };
    const { timeline } = buildShorts(script, durations(script), gaps, 60_000);
    const segments = timeline!.segments;
    expect(segments.map((s) => s.id)).toEqual(["sh-hook", "s3-l1", "s4-l1", "sh-outro"]);
    expect(segments[0]!.visual).toEqual({ component: "outro", question: "問い" });
    expect(segments[0]!.lines[0]).toMatchObject({ caption: "つかみの要点", highlights: ["要点"] });
    expect(segments[1]!.visual).toEqual({ component: "bullets", items: ["a", "b"] });
    // 場面のない文は、語りの文から機械的に作ったテロップと、要点の予備になる (つかみ・締めは図なし)
    expect(segments[2]!.visual?.component).toBe("bullets");
    expect(segments[2]!.lines[0]!.caption).toBeTruthy();
    expect(segments[3]!.visual).toBeUndefined();
    expect(segments[3]!.lines[0]!.caption).toBeTruthy();
    // 区間の間は、文の間と同じ長さ
    expect(segments[1]!.startMs - (segments[0]!.startMs + segments[0]!.durationMs)).toBe(150);
    expect(
      RenderInput.safeParse({
        schemaVersion: 1,
        theme: "auto",
        topic: { kind: "news", title: "t", facts: [] },
        landscape: timeline,
        shorts: timeline,
      }).success,
    ).toBe(true);
  });

  it("長さの上限で後ろのセリフを外しても、場面の区間が残る", () => {
    const script: Script = {
      ...base,
      shorts: {
        ...base.shorts,
        scenes: [{ lineIds: ["sh-hook"], component: "points", items: ["a", "b"] }],
      },
    };
    const result = buildShorts(script, durations(script, 5000), gaps, 16_000);
    expect(result.droppedLineIds).toEqual(["s4-l1"]);
    expect(result.timeline!.segments.map((s) => s.id)).toEqual(["sh-hook", "s3-l1", "sh-outro"]);
  });
});

describe("buildShorts (仕組み)", () => {
  const base = fixtureScript("sample");
  const caption = "要点の短いテロップ";
  const mechanism = {
    component: "mechanism" as const,
    lineIds: ["s3-l1"],
    captions: [{ caption }],
    actors: [
      { id: "a", icon: "server", label: "サーバー" },
      { id: "b", icon: "laptop", label: "PC" },
    ],
    steps: [
      { verb: "send" as const, from: "a", to: "b", item: "仕事", lineId: "s3-l1" },
      { verb: "send" as const, from: "b", to: "a", item: "結果", lineId: "s4-l1" },
    ],
  };
  const withScenes = (scenes: Script["shorts"]["scenes"]): Script => ({
    ...base,
    shorts: { ...base.shorts, scenes },
  });

  it("続く文は 1 つの図の続きになり、前の文の手順は終わった状態で出る", () => {
    const script = withScenes([
      mechanism,
      {
        component: "mechanism",
        lineIds: ["s4-l1"],
        captions: [{ caption }],
        actors: [],
        steps: [],
      },
    ]);
    const { timeline } = buildShorts(script, durations(script), gaps, 60_000);
    const [, first, second] = timeline!.segments;
    expect(first!.visual).toMatchObject({ component: "mechanism", lineId: "s3-l1" });
    expect(second!.visual).toMatchObject({
      component: "mechanism",
      lineId: "s4-l1",
      continued: true,
      before: 1,
    });
    expect((second!.visual as { actors: unknown }).actors).toEqual(
      (first!.visual as { actors: unknown }).actors,
    );
    expect(
      RenderInput.safeParse({
        schemaVersion: 1,
        theme: "auto",
        topic: { kind: "news", title: "t", facts: [] },
        landscape: timeline,
        shorts: timeline,
      }).success,
    ).toBe(true);
    // 手順ごとに効果音のイベントが出る
    const kinds = timelineSceneEvents(timeline!).map((e) => e.kind);
    expect(kinds.filter((k) => k === "stepSend")).toHaveLength(2);
  });

  it("長さの上限で続きの文を外すと、その文の手順も図から外れる", () => {
    const script = withScenes([
      mechanism,
      {
        component: "mechanism",
        lineIds: ["s4-l1"],
        captions: [{ caption }],
        actors: [],
        steps: [],
      },
    ]);
    const result = buildShorts(script, durations(script, 5000), gaps, 16_000);
    expect(result.droppedLineIds).toEqual(["s4-l1"]);
    const visual = result.timeline!.segments[1]!.visual as { steps: unknown[] };
    expect(visual.steps).toHaveLength(1);
  });

  it("手順の文を外して手順が空になるときは、要点の予備になる", () => {
    const script = withScenes([
      {
        ...mechanism,
        steps: [{ verb: "send", from: "a", to: "b", lineId: "s4-l1" }],
      },
    ]);
    const result = buildShorts(script, durations(script, 5000), gaps, 16_000);
    expect(result.timeline!.segments[1]!.visual?.component).toBe("bullets");
  });
});

describe("手書きの台本 (fixtures/shorts-scenes) から Shorts を組む", () => {
  const dir = join(process.cwd(), "fixtures", "shorts-scenes");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

  it("台本が 3 本以上ある", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it.each(files)("%s: 検証を通り、すべての文に場面とテロップが付き、描画の入力を通る", (file) => {
    const raw: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const script = Script.parse(normalizeScenes(raw).value);
    const { timeline, reason } = buildShorts(script, durations(script, 4000), gaps, 60_000);
    expect(reason).toBeUndefined();
    for (const segment of timeline!.segments) {
      const line = segment.lines[0]!;
      expect(line.caption, segment.id).toBeTruthy();
      expect(captionLength(line.caption!)).toBeLessThanOrEqual(24);
      expect(line.caption).not.toMatch(/[、。]/u);
      expect(line.caption!.split("\n").length).toBeLessThanOrEqual(2);
      expect(segment.visual, segment.id).toBeDefined();
    }
    const input = RenderInput.parse({
      schemaVersion: 1,
      theme: "auto",
      topic: { kind: "news", title: "t", facts: [] },
      landscape: timeline,
      shorts: timeline,
    });
    const events = timelineSceneEvents(input.shorts!);
    expect(events.filter((e) => e.kind === "sceneStart")).toHaveLength(timeline!.segments.length);
  });
});
