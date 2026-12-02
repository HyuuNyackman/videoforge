import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_FAMILY, FONT_NAME, MONO_FAMILY, MONO_NAME } from "./style.js";

const dir = new URL(".", import.meta.url).pathname;
const sources = readdirSync(dir).filter((f) => f.endsWith(".tsx") || f === "style.ts");

describe("フォントの指定", () => {
  it("同梱のフォントとライセンスの文書がある", () => {
    const fonts = new URL("./fonts/", import.meta.url).pathname;
    expect(existsSync(join(fonts, "NotoSansJP-VF.ttf"))).toBe(true);
    expect(readFileSync(join(fonts, "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE");
    expect(existsSync(join(fonts, "JetBrainsMono-VF.ttf"))).toBe(true);
    expect(readFileSync(join(fonts, "OFL-JetBrainsMono.txt"), "utf8")).toContain(
      "SIL Open Font License",
    );
  });

  it("共通の定数は同梱のフォントを先頭に指す", () => {
    expect(FONT_FAMILY.startsWith(`"${FONT_NAME}"`)).toBe(true);
    // コードは等幅のフォントを先頭にし、日本語は同梱の Noto Sans JP に落とす
    expect(MONO_FAMILY.startsWith(`"${MONO_NAME}"`)).toBe(true);
    expect(MONO_FAMILY).toContain(`"${FONT_NAME}"`);
  });

  it("部品の fontFamily は、共通の定数以外を使わない", () => {
    for (const file of sources) {
      const code = readFileSync(join(dir, file), "utf8");
      for (const m of code.matchAll(/fontFamily:\s*([^,\n}]+)/g)) {
        expect(m[1]?.trim(), `${file}`).toMatch(/^(FONT_FAMILY|MONO_FAMILY)$/);
      }
    }
  });

  it("部品の全体の背景 (background) に共通のフォントが付く", () => {
    const code = readFileSync(join(dir, "style.ts"), "utf8");
    expect(code).toMatch(/fontFamily: FONT_FAMILY/);
    for (const file of ["video.tsx", "thumbnail.tsx"]) {
      expect(readFileSync(join(dir, file), "utf8")).toContain("background(theme)");
    }
  });
});
