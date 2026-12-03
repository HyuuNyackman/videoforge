import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { RenderInput } from "../render/schema.js";
import { timelineSceneEvents } from "../render/scene-timing.js";
import { normalizeScenes } from "../script/scene.js";
import { buildShorts } from "./build.js";

describe("手書きのストーリーボード (fixtures/storyboard) から Shorts を組む", () => {
  const dir = join(process.cwd(), "fixtures", "storyboard");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

  it("性質の違う題材 (分散学習・CI・認証・CrowdGPT) がある", () => {
    expect(files).toHaveLength(4);
  });

  it.each(files)("%s: 警告なしで通り、仕組みの図が手順ごとの効果音のイベントを出す", (file) => {
    const raw: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const { value, warnings } = normalizeScenes(raw);
    expect(warnings).toEqual([]);
    const script = Script.parse(value);
    const lines = [
      ...script.sections.flatMap((s) => s.lines),
      script.shorts.hook,
      script.shorts.outro,
    ];
    const durations = new Map(lines.map((l) => [l.id, 4500]));
    const { timeline, reason } = buildShorts(
      script,
      durations,
      { lineMs: 150, sectionMs: 400 },
      60_000,
    );
    expect(reason).toBeUndefined();
    const mechanisms = timeline!.segments.filter((s) => s.visual?.component === "mechanism");
    expect(mechanisms.length).toBeGreaterThanOrEqual(2);
    expect(
      RenderInput.safeParse({
        schemaVersion: 1,
        theme: "auto",
        topic: { kind: "news", title: "t", facts: [] },
        landscape: timeline,
        shorts: timeline,
      }).success,
    ).toBe(true);
    const steps = timelineSceneEvents(timeline!).filter((e) => e.kind.startsWith("step"));
    expect(steps).toHaveLength(6);
  });
});
