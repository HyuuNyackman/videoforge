import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { MOTION_RULES, describeLeads, maxConcurrentLeads } from "../render/motion-rules.js";
import { timelineSceneLeads } from "../render/scene-timing.js";
import { normalizeScenes } from "../script/scene.js";
import { buildShorts } from "./build.js";

// 手書きの台本の見本を、本番と同じ経路 (正規化 → タイムライン) に通し、全場面の動きの時刻の表で、
// 同時に動く主役の動きが上限を超えないことを確かめる。

const FIXTURES = new URL("../../fixtures/shorts-scenes/", import.meta.url).pathname;
/** 1 文字あたりの語りの長さ (ミリ秒)。話す速さ 5 文字/秒 */
const MS_PER_CHAR = 200;

describe("見本の台本の主役の動きの予算", () => {
  it("手書きの台本の見本 (本番と同じ経路) の全場面で、2 つ以下", () => {
    const files = readdirSync(FIXTURES).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const raw: unknown = JSON.parse(readFileSync(join(FIXTURES, file), "utf8"));
      const script = Script.parse(normalizeScenes(raw).value);
      const lines = [
        ...script.sections.flatMap((section) => section.lines),
        script.shorts.hook,
        script.shorts.outro,
      ];
      const durations = new Map(
        lines.map((line) => [line.id, Math.max(1500, [...line.text].length * MS_PER_CHAR)]),
      );
      const shorts = buildShorts(script, durations, { lineMs: 150, sectionMs: 400 }, 60_000);
      expect(shorts.timeline, file).toBeDefined();
      for (const { segmentId, leads } of timelineSceneLeads(shorts.timeline!)) {
        expect(
          maxConcurrentLeads(leads),
          `${file} ${segmentId}\n${describeLeads(leads)}`,
        ).toBeLessThanOrEqual(MOTION_RULES.maxLeads);
      }
    }
  });
});
