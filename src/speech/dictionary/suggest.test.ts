import { describe, expect, it } from "vitest";
import { parsePronunciationDictionary } from "./schema.js";
import { PronunciationReport, formatDrafts, suggestEntries } from "./suggest.js";

const dictionary = parsePronunciationDictionary({
  version: 1,
  entries: [{ surface: "CLI", reading: "シーエルアイ", accentType: 0 }],
});

describe("suggestEntries", () => {
  const report = PronunciationReport.parse({
    proposals: [
      { surface: "Bun", reading: "バン" },
      { surface: "cli", reading: "シーエルアイ" },
      { surface: "Hono", reading: "hono" },
    ],
    unregistered: [
      { surface: "Zig", count: 1 },
      { surface: "Bun", count: 4 },
      { surface: "Astro", count: 3 },
    ],
  });

  it("辞書にある語を除き、LLM の案、出た回数の多い順に並べる", () => {
    expect(suggestEntries(report, dictionary)).toEqual([
      { surface: "Bun", reading: "バン", accentType: 0, source: "llm" },
      { surface: "Hono", reading: "", accentType: 0, source: "llm" },
      { surface: "Astro", reading: "", accentType: 0, source: "unregistered", count: 3 },
      { surface: "Zig", reading: "", accentType: 0, source: "unregistered", count: 1 },
    ]);
  });

  it("出力は JSON で、アクセントが仮であることを書く", () => {
    const out = JSON.parse(formatDrafts(suggestEntries(report, dictionary)));
    expect(out.note).toContain("仮");
    expect(out.entries[0]).toMatchObject({ surface: "Bun", moras: 2 });
    expect(out.entries).toHaveLength(4);
  });

  it("報告が空でも通る", () => {
    expect(suggestEntries(PronunciationReport.parse({}), dictionary)).toEqual([]);
  });
});
