import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { fixtureScript } from "../script/fixture.js";
import { RenderInput } from "../render/schema.js";
import { silentWav, wavDurationMs } from "../speech/wav.js";
import { buildShorts, buildTimeline, landscapeParts, totalMs } from "./build.js";

const gaps = { lineMs: 250, sectionMs: 600 };
const script: Script = fixtureScript("github:o/r");

/** 全セリフを同じ長さにした、WAV の長さの表。 */
function durationsOf(ms: number, overrides: Record<string, number> = {}) {
  const ids = [
    ...script.sections.flatMap((s) => s.lines.map((l) => l.id)),
    script.shorts.hook.id,
    script.shorts.outro.id,
  ];
  return new Map(ids.map((id) => [id, overrides[id] ?? ms]));
}

describe("buildTimeline", () => {
  it("WAV の実際の長さに、セリフの間と節の間を足す", () => {
    const durations = new Map(
      [
        ["s1-l1", 1000],
        ["s2-l1", 2000],
        ["s2-l2", 1500],
        ["s3-l1", 1234],
        ["s4-l1", 500],
      ].map(([id, ms]) => [id as string, wavDurationMs(silentWav(ms as number))]),
    );
    const timeline = buildTimeline(landscapeParts(script), durations, gaps);
    const [s1, s2, s3, s4] = timeline.segments;
    expect(s1).toMatchObject({ startMs: 0, durationMs: 1000 });
    expect(s2).toMatchObject({ startMs: 1600, durationMs: 2000 + 250 + 1500 });
    expect(s2!.lines.map((l) => l.startMs)).toEqual([1600, 1600 + 2000 + 250]);
    expect(s3!.startMs).toBe(1600 + 3750 + 600);
    expect(s4!.startMs + s4!.durationMs).toBe(timeline.durationMs);
    expect(timeline.durationMs).toBe(totalMs(landscapeParts(script), durations, gaps));
  });

  it("描画の入力のスキーマを通り、字幕は元の表記のまま", () => {
    const timeline = buildTimeline(landscapeParts(script), durationsOf(1000), gaps);
    expect(
      RenderInput.safeParse({
        schemaVersion: 1,
        theme: "dark",
        topic: { kind: "repo", title: "t", facts: [] },
        landscape: timeline,
      }).success,
    ).toBe(true);
    expect(timeline.segments[1]!.lines[1]!.text).toBe(script.sections[1]!.lines[1]!.text);
  });

  it("音声の長さがないセリフはエラー", () => {
    expect(() => buildTimeline(landscapeParts(script), new Map(), gaps)).toThrow("s1-l1");
  });
});

describe("buildShorts", () => {
  const shortsGaps = { lineMs: 150, sectionMs: 400 };

  it("本編と同じセリフの id を使い回し、hook と outro を前後に置く", () => {
    const result = buildShorts(script, durationsOf(1000), shortsGaps, 58_000);
    const timeline = result.timeline!;
    expect(timeline.segments.map((s) => s.id)).toEqual(["shorts-hook", "s3", "s4", "shorts-outro"]);
    expect(timeline.segments[0]).toMatchObject({ startMs: 0 });
    expect(timeline.segments[0]!.visual).toBeUndefined();
    expect(timeline.segments[1]!.lines[0]!.id).toBe("s3-l1");
    // 本編の節と同じ画面を使う
    expect(timeline.segments[1]!.visual).toEqual(script.sections[2]!.visual);
    expect(timeline.durationMs).toBe(4000 + 3 * 400);
    expect(result.droppedLineIds).toEqual([]);
  });

  it("35 秒を超えたら、後ろの節から外して収める", () => {
    const wide: Script = structuredClone(script);
    wide.sections[3]!.lines.push({ id: "s4-l2", speaker: "narrator", text: "後ろ" });
    const ids = [...wide.sections.flatMap((s) => s.lines.map((l) => l.id)), "sh-hook", "sh-outro"];
    const durations = new Map(ids.map((id) => [id, 8000]));
    // hook + s3-l1 + s4-l1 + s4-l2 + outro = 40 秒 + 間 → 35 秒を超える
    const result = buildShorts(wide, durations, shortsGaps, 35_000);
    expect(result.droppedLineIds).toEqual(["s4-l2"]);
    expect(result.timeline!.durationMs).toBeLessThanOrEqual(35_000);
  });

  it("58 秒を超えたら、選んだ節の後ろのセリフから外す", () => {
    const wide: Script = structuredClone(script);
    wide.sections[2]!.lines.push({ id: "s3-l2", speaker: "narrator", text: "二つ目" });
    wide.sections[2]!.lines.push({ id: "s3-l3", speaker: "narrator", text: "三つ目" });
    wide.sections[3]!.lines.push({ id: "s4-l2", speaker: "narrator", text: "後ろ" });
    const ids = [...wide.sections.flatMap((s) => s.lines.map((l) => l.id)), "sh-hook", "sh-outro"];
    const durations = new Map(ids.map((id) => [id, 10_000]));
    const result = buildShorts(wide, durations, shortsGaps, 58_000);
    // 全部で 7 セリフ (70 秒) → 後ろから s4-l2、s4-l1 (s4 は空になるので節ごと外れる) の順に外す
    expect(result.droppedLineIds).toEqual(["s4-l2", "s4-l1"]);
    expect(result.timeline!.durationMs).toBeLessThanOrEqual(58_000);
    expect(result.timeline!.segments.flatMap((s) => s.lines.map((l) => l.id))).toEqual([
      "sh-hook",
      "s3-l1",
      "s3-l2",
      "s3-l3",
      "sh-outro",
    ]);
  });

  it("後ろの節のセリフがなくなったら、その節ごと外す", () => {
    const result = buildShorts(script, durationsOf(15_000), shortsGaps, 58_000);
    expect(result.droppedLineIds).toEqual(["s4-l1"]);
    expect(result.timeline!.segments.map((s) => s.id)).toEqual([
      "shorts-hook",
      "s3",
      "shorts-outro",
    ]);
  });

  it("本編のセリフが 1 つも残らないときは Shorts を作らず、理由を返す", () => {
    const result = buildShorts(script, durationsOf(20_000), shortsGaps, 58_000);
    expect(result.timeline).toBeUndefined();
    expect(result.reason).toContain("収まらず");
  });

  it("ちょうど上限なら外さない", () => {
    const exact = buildShorts(script, durationsOf(1000), shortsGaps, 4000 + 3 * 400);
    expect(exact.timeline).toBeDefined();
  });
});
