import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Visual } from "../core/script-schema.js";
import { RenderBaseVisual, RenderVisual } from "../render/schema.js";

// 台本の `Visual` と描画の `RenderVisual` は、描画が他を import しないため別々に定義している。
// 食い違うと、台本が通っても描画の入力が通らなくなるので、ここで同じ形であることを確かめる。

const SAMPLES: Record<string, unknown> = {
  title: { component: "title", heading: "見出し", sub: "副題" },
  repoCard: { component: "repoCard" },
  articleCard: { component: "articleCard" },
  bullets: { component: "bullets", items: ["a", "b"] },
  code: { component: "code", language: "ts", code: "const a = 1;" },
  compare: { component: "compare", left: "L", right: "R", rows: [["x", "y", "z"]] },
  stat: { component: "stat", value: "1", label: "件" },
};

function components(schema: z.ZodDiscriminatedUnion): string[] {
  return schema.options.map((option) => {
    const { properties } = z.toJSONSchema(option) as unknown as {
      properties: { component: { const: string } };
    };
    return properties.component.const;
  });
}

describe("Visual と RenderVisual", () => {
  it("同じ部品の種類を持つ", () => {
    expect(components(Visual).sort()).toEqual(components(RenderBaseVisual).sort());
    expect(components(Visual).sort()).toEqual(Object.keys(SAMPLES).sort());
  });

  it("JSON スキーマが一致する (項目・必須・上限)", () => {
    expect(z.toJSONSchema(RenderBaseVisual)).toEqual(z.toJSONSchema(Visual));
  });

  it.each(Object.entries(SAMPLES))("%s の例は両方が受け付ける", (_name, sample) => {
    expect(Visual.parse(sample)).toEqual(RenderVisual.parse(sample));
  });

  it.each([
    { component: "bullets", items: ["only one"] },
    { component: "code", language: "ts", code: "x".repeat(401) },
    { component: "unknown" },
  ])("不正な例は両方が断る: %j", (bad) => {
    expect(Visual.safeParse(bad).success).toBe(false);
    expect(RenderVisual.safeParse(bad).success).toBe(false);
  });
});
