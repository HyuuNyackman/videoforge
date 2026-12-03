import { describe, expect, it } from "vitest";
import { scriptJsonSchema } from "../core/script-schema.js";
import { Script } from "../core/script-schema.js";
import { toLlmJsonSchema } from "../llm/index.js";
import { fixtureScript } from "./fixture.js";
import { normalizeVisuals, VISUAL_COMPONENTS, withVisualComponentEnum } from "./visual.js";

describe("withVisualComponentEnum", () => {
  it("簡単にしたスキーマの visual.component に、使える値の enum を残す", () => {
    const schema = withVisualComponentEnum(toLlmJsonSchema(scriptJsonSchema()));
    const json = JSON.stringify(schema);
    expect(json).toContain(
      `"component":{"type":"string","enum":${JSON.stringify(VISUAL_COMPONENTS)}}`,
    );
    expect(VISUAL_COMPONENTS).toEqual([
      "title",
      "repoCard",
      "articleCard",
      "bullets",
      "code",
      "compare",
      "stat",
    ]);
  });
});

describe("normalizeVisuals", () => {
  const withComponent = (component: unknown, extra: Record<string, unknown> = {}) => {
    const script = structuredClone(fixtureScript("k")) as unknown as {
      sections: { visual: unknown }[];
    };
    script.sections[1]!.visual = { component, ...extra };
    return script;
  };

  it("知らない component は bullets にし、節の本文から箇条書きを作って警告する", () => {
    const { value, warnings } = normalizeVisuals(withComponent("timeline"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("sections.1.visual");
    expect(warnings[0]).toContain("timeline");
    const parsed = Script.safeParse(value);
    expect(parsed.success).toBe(true);
    const visual = parsed.data!.sections[1]!.visual;
    expect(visual.component).toBe("bullets");
    if (visual.component === "bullets") {
      expect(visual.items.length).toBeGreaterThanOrEqual(2);
      expect(visual.items.length).toBeLessThanOrEqual(5);
      expect(visual.items.every((item) => [...item].length <= 40)).toBe(true);
    }
  });

  it("items が使えるときは、それを bullets の items にする", () => {
    const { value } = normalizeVisuals(withComponent("list", { items: ["あ", "い", "う"] }));
    const parsed = Script.parse(value);
    expect(parsed.sections[1]!.visual).toEqual({ component: "bullets", items: ["あ", "い", "う"] });
  });

  it("知っている component は触らず、警告も出さない", () => {
    const raw = fixtureScript("k");
    const { value, warnings } = normalizeVisuals(raw);
    expect(warnings).toEqual([]);
    expect(value).toEqual(raw);
  });
});

describe("normalizeVisuals: 部品の形の誤りは台本全体を落とさない", () => {
  const withVisual = (visual: unknown) => {
    const script = structuredClone(fixtureScript("k")) as unknown as {
      sections: { visual?: unknown }[];
    };
    script.sections[1]!.visual = visual;
    return script;
  };
  const cases: [string, unknown][] = [
    ["rows の欠け", { component: "compare", left: "A", right: "B" }],
    ["rows の行が短い", { component: "compare", left: "A", right: "B", rows: [["x", "y"]] }],
    ["型の違い", { component: "stat", value: 12, label: "件" }],
    ["items が配列でない", { component: "bullets", items: "あ" }],
  ];

  it.each(cases)("%s: 台本は通り、その章だけ bullets になり、理由を警告する", (_name, visual) => {
    const raw = withVisual(visual);
    expect(Script.safeParse(raw).success).toBe(false);
    const { value, warnings } = normalizeVisuals(raw);
    const parsed = Script.parse(value);
    expect(parsed.sections[1]!.visual.component).toBe("bullets");
    expect(parsed.sections[0]).toEqual(fixtureScript("k").sections[0]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("sections.1.visual");
    expect(warnings[0]).toContain("bullets に置き換えました");
  });

  it("部品の指定そのものがなくても、通る", () => {
    const { value, warnings } = normalizeVisuals(withVisual(undefined));
    expect(Script.safeParse(value).success).toBe(true);
    expect(warnings[0]).toContain("部品の指定がない");
  });

  it("本体 (語り・題) の誤りは、今までどおり落ちる", () => {
    const raw = withVisual({ component: "compare", left: "A", right: "B" }) as unknown as {
      metadata: { title: unknown };
    };
    raw.metadata.title = 123;
    expect(Script.safeParse(normalizeVisuals(raw).value).success).toBe(false);
    const noLines = withVisual({ component: "stat", value: "1", label: "a" }) as unknown as {
      sections: { lines: unknown }[];
    };
    noLines.sections[0]!.lines = [];
    expect(Script.safeParse(normalizeVisuals(noLines).value).success).toBe(false);
  });
});
