import { describe, expect, it } from "vitest";
import { AUTO_THEME, THEMES, pickTheme } from "./theme.js";

describe("テーマの選び方", () => {
  it("テーマは 3 種以上で、id が重ならない", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
  });

  it("同じキーなら、何度でも同じテーマ", () => {
    for (const key of ["owner/repo", "https://example.com/a", "題材"]) {
      expect(pickTheme(AUTO_THEME, key)).toBe(pickTheme(AUTO_THEME, key));
    }
  });

  it("キーが変わるとテーマが回る (3 種以上に散らばる)", () => {
    const used = new Set(
      Array.from({ length: 60 }, (_, i) => pickTheme(AUTO_THEME, `repo-${i}`).id),
    );
    expect(used.size).toBeGreaterThanOrEqual(3);
  });

  it("id を決めてあれば、キーによらずそのテーマ", () => {
    expect(pickTheme("light", "a").id).toBe("light");
    expect(pickTheme("light", "b").id).toBe("light");
  });

  it("知らない id は、キーで決める", () => {
    expect(pickTheme("nope", "a")).toBe(pickTheme(AUTO_THEME, "a"));
  });
});
