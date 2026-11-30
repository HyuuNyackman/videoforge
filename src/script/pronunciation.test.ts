import { describe, expect, it } from "vitest";
import { fixtureScript } from "./fixture.js";
import { reviewPronunciations } from "./pronunciation.js";
import { parsePronunciationDictionary } from "../speech/dictionary/index.js";
import { emptyDictionary, topic } from "./testing.js";

function scriptWith(texts: string[], pronunciations: { surface: string; reading: string }[]) {
  const script = fixtureScript(topic.key);
  script.sections[1]!.lines = texts.map((text, i) => ({ id: `x${i}`, speaker: "narrator", text }));
  script.pronunciations = pronunciations;
  // fixture の他のセリフの英字は Zod だけ
  return script;
}

describe("reviewPronunciations", () => {
  it("カタカナ以外の読みと、台本にない表記を捨てる", () => {
    const script = scriptWith(
      ["Remotion と Vite を使います。"],
      [
        { surface: "Remotion", reading: "リモーション" },
        { surface: "Vite", reading: "vite" },
        { surface: "Deno", reading: "デノ" },
      ],
    );
    const review = reviewPronunciations(script, emptyDictionary);
    expect(review.proposals).toEqual([{ surface: "Remotion", reading: "リモーション" }]);
    expect(review.dropped).toEqual([
      { surface: "Vite", reading: "vite", reason: "not-katakana" },
      { surface: "Deno", reading: "デノ", reason: "not-in-script" },
    ]);
  });

  it("辞書にある語は辞書の読みを使うので、案から外す", () => {
    const dictionary = parsePronunciationDictionary({
      version: 1,
      entries: [{ surface: "CLI", reading: "シーエルアイ", accentType: 0 }],
    });
    const script = scriptWith(["cli を作ります。"], [{ surface: "CLI", reading: "クリ" }]);
    const review = reviewPronunciations(script, dictionary);
    expect(review.proposals).toEqual([]);
    expect(review.dropped).toEqual([{ surface: "CLI", reading: "クリ", reason: "in-dictionary" }]);
    expect(review.unregistered.map((u) => u.surface)).not.toContain("cli");
  });

  it("辞書にも案にもない英字の語を、出た回数つきで報告する", () => {
    const script = scriptWith(
      ["Remotion と Node.js を使い、Node.js で動かします。", "Vite もあります。"],
      [{ surface: "Remotion", reading: "リモーション" }],
    );
    const review = reviewPronunciations(script, emptyDictionary);
    expect(review.unregistered).toEqual(
      expect.arrayContaining([
        { surface: "Node.js", count: 2 },
        { surface: "Vite", count: 1 },
      ]),
    );
    expect(review.unregistered.map((u) => u.surface)).not.toContain("Remotion");
  });

  it("文末の句点は語に含めない", () => {
    const script = scriptWith(["これは Vite."], []);
    expect(reviewPronunciations(script, emptyDictionary).unregistered).toContainEqual({
      surface: "Vite",
      count: 1,
    });
  });
});
