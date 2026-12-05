import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { cuesToTime } from "../render/narration-cues.js";
import { SCENE_LINES_MAX, Scene, upgradeScene } from "../render/scene.js";
import { timelineFrames } from "../render/frames.js";
import { RenderInput } from "../render/schema.js";
import { timelineSceneEvents } from "../render/scene-timing.js";
import { SCENES_MAX, SCENES_MIN, checkShorts } from "../script/check.js";
import { fixtureScript } from "../script/fixture.js";
import { normalizeScenes } from "../script/scene.js";
import { buildShorts } from "./build.js";

const gaps = { lineMs: 150, sectionMs: 400 };
const durations = (script: Script, ms = 3000): Map<string, number> =>
  new Map(
    [...script.sections.flatMap((s) => s.lines), script.shorts.hook, script.shorts.outro].map(
      (line) => [line.id, ms],
    ),
  );

describe("場面の lineIds", () => {
  it("1 文 = 1 場面の古い形 (lineId・caption・highlights) は、lineIds・captions として読める", () => {
    const scene = Scene.parse({
      component: "points",
      lineId: "a1",
      items: ["x", "y"],
      caption: "要点",
      highlights: ["要"],
    });
    expect(scene.lineIds).toEqual(["a1"]);
    expect(scene.captions).toEqual([{ caption: "要点", highlights: ["要"] }]);
    expect(upgradeScene({ lineIds: ["b"], component: "points" })).toEqual({
      lineIds: ["b"],
      component: "points",
    });
  });

  it("またがれる文は 1〜4 個", () => {
    const base = { component: "points", items: ["x", "y"] };
    expect(Scene.safeParse({ ...base, lineIds: [] }).success).toBe(false);
    const many = Array.from({ length: SCENE_LINES_MAX + 1 }, (_, i) => `l${i}`);
    expect(Scene.safeParse({ ...base, lineIds: many }).success).toBe(false);
    expect(Scene.safeParse({ ...base, lineIds: many.slice(0, SCENE_LINES_MAX) }).success).toBe(
      true,
    );
  });
});

describe("台本の場面の整合 (lineIds)", () => {
  const base = fixtureScript("sample"); // Shorts は sh-hook・s3-l1・s4-l1・sh-outro
  const points = (lineIds: string[]) =>
    Scene.parse({ component: "points", lineIds, items: ["a", "b"] });
  const issues = (scenes: Scene[]): string[] => {
    const result = Script.safeParse({ ...base, shorts: { ...base.shorts, scenes } });
    return result.success ? [] : result.error.issues.map((i) => i.message);
  };

  it("続く文にまたがる場面は通る", () => {
    expect(issues([points(["sh-hook", "s3-l1"]), points(["s4-l1", "sh-outro"])])).toEqual([]);
  });

  it("別の場面と重なる・語りの順に続かない・Shorts にない文は断る", () => {
    expect(issues([points(["sh-hook", "s3-l1"]), points(["s3-l1"])]).join()).toMatch(/別の場面/);
    expect(issues([points(["sh-hook", "s4-l1"])]).join()).toMatch(/順に続けて/);
    expect(issues([points(["nothing"])]).join()).toMatch(/Shorts のセリフにない/);
  });
});

describe("normalizeScenes: 複数の文にまたがる場面", () => {
  const raw = (): Record<string, unknown> => {
    const script = fixtureScript("sample");
    return JSON.parse(JSON.stringify(script)) as Record<string, unknown>;
  };
  const withScenes = (scenes: unknown[]): Record<string, unknown> => {
    const value = raw();
    (value["shorts"] as Record<string, unknown>)["scenes"] = scenes;
    return value;
  };

  it("文ごとのテロップを作り、続かない・重なる文は外して警告する", () => {
    const { value, warnings } = normalizeScenes(
      withScenes([
        {
          component: "points",
          lineIds: ["sh-hook", "s3-l1", "s3-l1", "s4-l1", "no-line"],
          items: ["a", "b"],
          captions: [{ caption: "つかみ" }],
        },
        { component: "points", lineIds: ["s3-l1"], items: ["a", "b"] },
        { component: "outro", lineId: "sh-outro", question: "?" },
      ]),
    );
    const scenes = (value as { shorts: { scenes: Scene[] } }).shorts.scenes;
    expect(scenes[0]!.lineIds).toEqual(["sh-hook", "s3-l1", "s4-l1"]);
    expect(scenes[0]!.captions).toHaveLength(3);
    expect(scenes[1]!.lineIds).toEqual(["sh-outro"]);
    expect(warnings.some((w) => w.includes("no-line"))).toBe(true);
    expect(Script.safeParse(value).success).toBe(true);
  });

  it("語りの順に続かない文は、そこで切る", () => {
    const { value, warnings } = normalizeScenes(
      withScenes([{ component: "points", lineIds: ["sh-hook", "s4-l1"], items: ["a", "b"] }]),
    );
    const scenes = (value as { shorts: { scenes: Scene[] } }).shorts.scenes;
    expect(scenes[0]!.lineIds).toEqual(["sh-hook"]);
    expect(warnings.some((w) => w.includes("続かない"))).toBe(true);
  });
});

describe("buildShorts: 複数の文にまたがる場面", () => {
  const base = fixtureScript("sample");
  const benefits = Scene.parse({
    component: "benefits",
    lineIds: ["s3-l1", "s4-l1"],
    benefits: [
      { icon: "zap", head: "速さ", text: "速い" },
      { icon: "shield", head: "安全", text: "安全" },
      { icon: "check", head: "手軽", text: "手軽" },
    ],
    captions: [{ caption: "速さ" }, { caption: "安全", highlights: ["安全"] }],
  });
  const script: Script = {
    ...base,
    sections: base.sections.map((section) =>
      section.id === "s3"
        ? { ...section, lines: [{ ...section.lines[0]!, text: "まず速さ。" }] }
        : section.id === "s4"
          ? { ...section, lines: [{ ...section.lines[0]!, text: "次に安全です。" }] }
          : section,
    ),
    shorts: {
      ...base.shorts,
      scenes: [
        Scene.parse({ component: "outro", lineIds: ["sh-hook"], question: "?" }),
        benefits,
        Scene.parse({ component: "outro", lineIds: ["sh-outro"], question: "?" }),
      ],
    },
  };

  it("またがる文は 1 つの区間になり、文ごとのテロップと時刻が付く", () => {
    const { timeline } = buildShorts(script, durations(script, 4000), gaps, 60_000);
    const [, segment] = timeline!.segments;
    expect(timeline!.segments.map((s) => s.id)).toEqual(["sh-hook", "s3-l1", "sh-outro"]);
    expect(segment!.lines.map((l) => l.id)).toEqual(["s3-l1", "s4-l1"]);
    expect(segment!.lines.map((l) => l.caption)).toEqual(["速さ", "安全"]);
    expect(segment!.lines[1]!.highlights).toEqual(["安全"]);
    expect(segment!.durationMs).toBe(4000 + 150 + 4000);
  });

  it("項目が出る位置は、語る文の時刻に合う (2 つ目の項目は 2 文目の中)", () => {
    const { timeline } = buildShorts(script, durations(script, 4000), gaps, 60_000);
    const visual = timeline!.segments[1]!.visual;
    if (visual?.component !== "benefits") throw new Error("メリット列挙ではありません");
    const [first, second] = visual.cues!;
    // 2 文目は区間の 4150〜8150 ms (割合 0.509〜1)。「安全」は 2 文目の「次に」の後
    expect(first!).toBeLessThan(4000 / 8150);
    expect(second!).toBeGreaterThan(4150 / 8150);
    expect(second!).toBeLessThan(1);
  });

  it("上限で後ろの文を外すと、場面は残った文だけにまたがる", () => {
    const result = buildShorts(script, durations(script, 4000), gaps, 14_000);
    expect(result.droppedLineIds).toEqual(["s4-l1"]);
    const segment = result.timeline!.segments[1]!;
    expect(segment.lines.map((l) => l.id)).toEqual(["s3-l1"]);
    expect(segment.id).toBe("s3-l1");
  });

  it("動きの時刻は、またがる区間の長さで決まり、描画の入力に通る", () => {
    const { timeline } = buildShorts(script, durations(script, 4000), gaps, 60_000);
    const input = RenderInput.parse({
      schemaVersion: 1,
      theme: "auto",
      topic: { kind: "news", title: "題", facts: [] },
      landscape: timeline,
      shorts: timeline,
    });
    const events = timelineSceneEvents(input.shorts!);
    const segment = input.shorts!.segments[1]!;
    const from = Math.round((segment.startMs / 1000) * 30);
    const items = events.filter((e) => e.segmentId === "s3-l1" && e.kind === "itemIn");
    expect(items.length).toBeGreaterThan(0);
    // 2 つ目の項目は 2 文目の始まり (4150 ms 後) より後に出る
    expect(items[1]!.frame - from).toBeGreaterThan(Math.round((4150 / 1000) * 30) - 1);
    expect(timelineFrames(input.shorts!)).toBeGreaterThan(from);
  });
});

describe("cuesToTime", () => {
  it("字数の割合を、文の間の空きを入れた時刻の割合にする", () => {
    const lines = [
      { chars: 10, startMs: 0, durationMs: 1000 },
      { chars: 10, startMs: 1500, durationMs: 1000 },
    ];
    expect(cuesToTime([0, 0.25, 0.5, 0.75, 1], lines, 0, 2500)).toEqual([0, 0.2, 0.4, 0.8, 1]);
  });
});

describe("Docker VMM の長い見本 (1 分以内)", () => {
  const raw: unknown = JSON.parse(
    readFileSync("fixtures/shorts-scenes/long-docker-vmm.json", "utf8"),
  );
  const normalized = normalizeScenes(raw);
  const script = Script.parse(normalized.value);

  it("警告なしに読め、場面は 4〜6 個で、複数の文にまたがる", () => {
    expect(normalized.warnings).toEqual([]);
    const scenes = script.shorts.scenes!;
    expect(scenes.length).toBeGreaterThanOrEqual(SCENES_MIN);
    expect(scenes.length).toBeLessThanOrEqual(SCENES_MAX);
    expect(scenes.some((scene) => scene.lineIds.length >= 2)).toBe(true);
    expect(scenes.map((s) => s.component)).toEqual([
      "hook",
      "timeline",
      "beforeafter",
      "benefits",
      "outro",
    ]);
  });

  it("つかみの 1 文目は得られることを言い、「一般提供」は説明の文にある", () => {
    expect(script.shorts.hook.text).not.toMatch(/一般提供|発表|リリース/);
    const lines = script.sections.flatMap((section) => section.lines);
    expect(lines.some((line) => line.text.includes("一般提供"))).toBe(true);
    expect(checkShorts(script, { thumbnailMaxChars: 18, shortsMaxChars: 290 })).toEqual([]);
  });

  it("語りの字数から決めた長さが 60 秒以内", () => {
    const ms = new Map(
      [
        ...script.sections.flatMap((section) => section.lines),
        script.shorts.hook,
        script.shorts.outro,
      ].map((line) => [line.id, Math.max(1500, [...line.text].length * 200)]),
    );
    const result = buildShorts(script, ms, { lineMs: 150, sectionMs: 400 }, 60_000);
    expect(result.droppedLineIds).toEqual([]);
    expect(result.timeline!.durationMs).toBeLessThanOrEqual(60_000);
    expect(result.timeline!.segments).toHaveLength(5);
  });
});
