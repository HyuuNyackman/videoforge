import { describe, expect, it } from "vitest";
import { summarizeProblems, type CheckProblem } from "./check.js";
import { groupSchemaIssues } from "./generate.js";
import { sanitizeProblems } from "./llm-stage.js";

describe("summarizeProblems", () => {
  it("同じ種類の誤りを 1 つの文にまとめ、場所を足す", () => {
    const problems: CheckProblem[] = [
      { code: "beforeafter-unbalanced", lineId: "a1", message: "a1: 字数が離れています" },
      { code: "beforeafter-unbalanced", lineId: "a2", message: "a2: 字数が離れています" },
      { code: "points-heavy", message: "要点が多すぎます" },
    ];
    const out = summarizeProblems(problems);
    expect(out).toHaveLength(2);
    expect(out[1]).toContain("a2");
  });

  it("構造に関わる誤りを先に並べる", () => {
    const out = summarizeProblems([
      { code: "title-no-name", message: "題" },
      { code: "scenes-count", message: "場面" },
    ]);
    expect(out).toEqual(["場面", "題"]);
  });

  it("作り直しに添えられる件数の上限の中に、種類ごとの誤りが収まる", () => {
    const many: CheckProblem[] = Array.from({ length: 8 }, (_, i) => ({
      code: "beforeafter-unbalanced" as const,
      lineId: `l${i}`,
      message: `l${i}: 離れています`,
    }));
    const out = sanitizeProblems([
      ...summarizeProblems(many),
      ...summarizeProblems([{ code: "scenes-count", message: "場面が 3 個です" }]),
    ]);
    expect(out.some((text) => text.includes("場面が 3 個"))).toBe(true);
  });
});

describe("groupSchemaIssues", () => {
  it("添字だけが違う同じ誤りを 1 つにまとめる", () => {
    const out = groupSchemaIssues([
      { path: ["sections", 0, "lines", 1, "text"], message: "長すぎます" },
      { path: ["sections", 2, "lines", 0, "text"], message: "長すぎます" },
      { path: ["metadata", "title"], message: "必須です" },
    ]);
    expect(out).toEqual([
      "sections.0.lines.1.text: 長すぎます (同じ誤りがほかに 1 か所)",
      "metadata.title: 必須です",
    ]);
  });
});
