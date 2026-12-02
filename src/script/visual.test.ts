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
    expect(warnings[0]).toContain("sections.1.visual.component");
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
