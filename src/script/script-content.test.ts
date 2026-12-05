import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { checkScenes, checkVoice } from "./check.js";
import { buildPrompt, PROMPT_VERSION } from "./prompt.js";
import { normalizeScenes } from "./scene.js";
import { emptyDictionary, topic } from "./testing.js";

describe("構成 (つかみ → 困りごと → 仕組み → 効果 → 使いどころ) の見本", () => {
  it("要点だけにならず、役割に合う型が並び、語りの検査を通る", async () => {
    const raw: unknown = JSON.parse(
      await readFile("fixtures/shorts-scenes/script-content-aster.json", "utf8"),
    );
    const normalized = normalizeScenes(raw);
    expect(normalized.warnings).toEqual([]);
    const script = Script.parse(normalized.value);
    const kinds = (script.shorts.scenes ?? []).map((scene) => scene.component);
    expect(kinds).toEqual([
      "hook",
      "beforeafter",
      "mechanism",
      "procedure",
      "chart",
      "snippet",
      "outro",
    ]);
    expect(checkScenes(script)).toEqual([]);
    expect(checkVoice(script)).toEqual([]);
  });
});

describe("台本のプロンプト", () => {
  const prompt = buildPrompt({
    topic,
    dictionarySurfaces: emptyDictionary.entries.map((e) => e.surface),
    shortsTargetChars: 150,
    shortsTargetSeconds: 30,
  });

  it("版を上げ、「材料」を語りに出さないことと、順番・型の使い分けを伝える", () => {
    expect(PROMPT_VERSION).toBe("script-15");
    expect(prompt).toContain("語りに「材料」という語を出さない");
    expect(prompt).toContain("①つかみ (結論) → ②困りごと・今まで → ③仕組み・変わった点");
    expect(prompt).toContain("`points` は 1 本に最大 1 回");
  });

  it("困りごと・今までは前と後、変わった点・利点はメリット列挙と伝える", () => {
    expect(prompt).toContain("②困りごと・今まで → `beforeafter`");
    expect(prompt).toContain("④変わった点・利点・効果 → `benefits`");
    expect(prompt).toContain("`stack` は層が主題のときだけ");
  });

  it("材料から列挙と表を先に探し、つかみは平易な言葉で一番広い利点にする", () => {
    expect(prompt).toContain("材料から「列挙」と「表」を探す");
    expect(prompt).toContain("`benefits` の場面を必ず 1 つ使い");
    expect(prompt).toContain("`beforeafter` の場面を、環境ごとの行で必ず 1 つ使う");
    expect(prompt).toContain("いちばん広く効く利点");
    expect(prompt).toContain("1 文は 1 つの事実だけ");
  });

  it("「材料からは分かりません」を例として勧めない", () => {
    expect(prompt).not.toContain("材料からは分かりません");
  });
});
