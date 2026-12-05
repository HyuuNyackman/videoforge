import { describe, expect, it } from "vitest";
import {
  ThinMaterialError,
  materialChars,
  materialSections,
  presentMaterialIds,
  renderMaterials,
  significantNumbers,
  ungroundedNumbers,
} from "./materials.js";
import { topic } from "./testing.js";

const rich = {
  ...topic,
  stars: 1200,
  license: "MIT",
  materials: {
    latestRelease: {
      tag: "v2.1.0",
      body: "Adds streaming support",
      publishedAt: "2026-11-20T00:00:00Z",
    },
    languages: [
      { name: "TypeScript", percent: 80.5 },
      { name: "Rust", percent: 19.5 },
    ],
    topLevelEntries: ["src/", "README.md"],
    articleBody: "記事の本文",
  },
};

describe("materialSections", () => {
  it("材料の種類ごとに取り出し、ないものは出さない", () => {
    expect(presentMaterialIds(topic)).toEqual(["meta", "description", "excerpt"]);
    expect(presentMaterialIds(rich)).toEqual([
      "meta",
      "description",
      "excerpt",
      "release",
      "languages",
      "structure",
      "license",
      "article",
    ]);
  });

  it("プロンプトの本文は、種類の見出しで区切る", () => {
    const text = renderMaterials(rich);
    expect(text).toContain("[release] 最新のリリースの注記");
    expect(text).toContain("TypeScript 80.5%");
    expect(text).toContain("src/");
    expect(materialSections(rich).find((s) => s.id === "article")?.text).toBe("記事の本文");
  });
});

describe("数字の検査", () => {
  it("1 桁の整数は数えず、全角・桁区切りをそろえる", () => {
    expect(significantNumbers("3 つの点、12,000 件、２０２６年、v2.1")).toEqual([
      "12000",
      "2026",
      "2.1",
    ]);
  });

  it("材料にない数字だけを挙げる", () => {
    const lines = [
      { text: "星は 1200 個で、利用者は 5000 人います。" },
      { text: "2026 年のことです。" },
    ];
    // 1200 は星の数にある。2026 は日付にある。5000 は材料にない
    expect(ungroundedNumbers({ ...rich, publishedAt: "2026-11-01T00:00:00Z" }, lines)).toEqual([
      "5000",
    ]);
  });
});

describe("materialChars", () => {
  it("説明・抜粋・記事の本文などの合計を数え、基本の情報は数えない", () => {
    const base = { ...topic, description: "あいうえお", excerpt: "かきく" };
    expect(materialChars(base)).toBe(8);
    expect(
      materialChars({ ...base, materials: { ...base.materials, articleBody: "さしすせそ" } }),
    ).toBe(13);
  });

  it("足りないときの誤りに、字数と下限を載せる", () => {
    expect(new ThinMaterialError(971, 1000).message).toContain("971 字、必要 1000 字");
  });
});
