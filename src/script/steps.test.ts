import { describe, expect, it } from "vitest";
import {
  BEAT_ROLE,
  FactList,
  Outline,
  Review,
  checkFacts,
  checkOutline,
  checkStructure,
  reviewJsonSchema,
} from "./steps.js";
import { stagedFacts, stagedOutline, stagedScript, topic } from "./testing.js";

describe("段階ごとの出力の形 (Zod)", () => {
  it("事実の一覧: 各事実に出典の種類と目印が要る", () => {
    expect(FactList.safeParse(stagedFacts).success).toBe(true);
    const noSource = {
      facts: stagedFacts.facts.map((fact) => ({
        id: fact.id,
        text: fact.text,
        evidence: fact.evidence,
      })),
    };
    expect(FactList.safeParse(noSource).success).toBe(false);
    const unknownSource = {
      facts: stagedFacts.facts.map((fact) => ({ ...fact, source: "blog" })),
    };
    expect(FactList.safeParse(unknownSource).success).toBe(false);
    expect(FactList.safeParse({ facts: stagedFacts.facts.slice(0, 2) }).success).toBe(false);
  });

  it("構成: 節の型は決まった名前だけ", () => {
    expect(Outline.safeParse(stagedOutline).success).toBe(true);
    const bad = structuredClone(stagedOutline);
    (bad.sections[0] as { beat: string }).beat = "intro";
    expect(Outline.safeParse(bad).success).toBe(false);
  });

  it("見直し: 指摘の種類は決まった名前、台本は台本のスキーマ", () => {
    const script = stagedScript(topic.key);
    const ok = {
      findings: [{ kind: "unsupported-number", where: "s2-l1", note: "材料にない数字" }],
      script,
    };
    expect(Review.safeParse(ok).success).toBe(true);
    expect(
      Review.safeParse({ ...ok, findings: [{ kind: "typo", where: "s1", note: "x" }] }).success,
    ).toBe(false);
    expect(Review.safeParse({ findings: [], script: { schemaVersion: 1 } }).success).toBe(false);
    expect(reviewJsonSchema()).toMatchObject({ required: ["findings", "script"] });
  });
});

describe("構成の検査", () => {
  it("決まった 6 つの節の型が順にそろい、事実の id が実在すれば通る", () => {
    expect(checkOutline(stagedOutline, stagedFacts)).toEqual([]);
  });

  it("最後に summary を足してもよい", () => {
    const withSummary = structuredClone(stagedOutline);
    withSummary.sections.push({
      id: "s7",
      beat: "summary",
      heading: "まとめ",
      factIds: [],
      points: ["まとめ"],
    });
    expect(checkOutline(withSummary, stagedFacts)).toEqual([]);
  });

  it("節の型が欠ける・順が違うと問題になる", () => {
    const missing = structuredClone(stagedOutline);
    missing.sections[4]!.beat = "how"; // difference が欠け、how が 2 つ
    expect(checkOutline(missing, stagedFacts)[0]).toContain("節の型は、この順に");
    const swapped = structuredClone(stagedOutline);
    [swapped.sections[0], swapped.sections[1]] = [swapped.sections[1]!, swapped.sections[0]!];
    expect(checkOutline(swapped, stagedFacts)[0]).toContain("節の型は、この順に");
  });

  it("実在しない事実の id と、事実のない節 (違い・注意点以外) は問題になる", () => {
    const bad = structuredClone(stagedOutline);
    bad.sections[0]!.factIds = ["f9"];
    bad.sections[2]!.factIds = [];
    const problems = checkOutline(bad, stagedFacts);
    expect(problems.some((p) => p.includes("f9"))).toBe(true);
    expect(problems.some((p) => p.includes("仕組み"))).toBe(true);
  });
});

describe("事実の検査", () => {
  it("材料にない種類を出典にすると問題になる", () => {
    const problems = checkFacts(stagedFacts, ["description"]);
    expect(problems.some((p) => p.includes("excerpt"))).toBe(true);
  });
});

describe("台本の節が構成と合うか", () => {
  it("節の数と role の並びが構成と同じなら通る", () => {
    expect(checkStructure(stagedScript(topic.key), stagedOutline)).toEqual([]);
  });

  it("節が足りないと問題になる", () => {
    const script = stagedScript(topic.key);
    script.sections = script.sections.slice(0, 4);
    expect(checkStructure(script, stagedOutline)[0]).toContain("構成と違います");
  });

  it("構成の節の型は、台本の節の種類に対応する", () => {
    expect(BEAT_ROLE.example).toBe("usecase");
    expect(BEAT_ROLE.caveat).toBe("caveat");
  });
});
