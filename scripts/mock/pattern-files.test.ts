import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { entrySource, isPatternId, listPatternIds } from "./pattern-files.js";

const PATTERNS_DIR = fileURLToPath(new URL("./patterns/", import.meta.url));

describe("isPatternId", () => {
  it("2 桁の番号と、小文字の名前", () => {
    expect(isPatternId("02-terminal")).toBe(true);
    expect(isPatternId("12-glass-morphism")).toBe(true);
    expect(isPatternId("2-terminal")).toBe(false);
    expect(isPatternId("02-Terminal")).toBe(false);
    expect(isPatternId("02-")).toBe(false);
    expect(isPatternId("../02-terminal")).toBe(false);
  });
});

describe("listPatternIds", () => {
  it(".tsx のうち、id の形のものだけを番号の順に返す", () => {
    expect(
      listPatternIds(["10-pop.tsx", "02-terminal.tsx", "fonts", "README.md", "x.tsx"]),
    ).toEqual(["02-terminal", "10-pop"]);
  });
});

describe("entrySource", () => {
  it("入口から見た相対パスで、Root とパターンを import する", () => {
    const src = entrySource({
      entryDir: "/repo/runs/mock/patterns",
      rootFile: "/repo/scripts/mock/pattern-root.tsx",
      patternFile: "/repo/scripts/mock/patterns/02-terminal.tsx",
    });
    expect(src).toContain('from "../../../scripts/mock/pattern-root.js"');
    expect(src).toContain('from "../../../scripts/mock/patterns/02-terminal.js"');
    // Remotion の bundler は、入口に registerRoot が書かれていることを確かめる
    expect(src).toContain("registerRoot(patternRoot(pattern));");
  });
});

describe("patterns/ のファイル", () => {
  it("どのファイルも、ファイル名と同じ id の pattern を export する", async () => {
    const ids = listPatternIds(await readdir(PATTERNS_DIR));
    expect(ids).toContain("01-neon-hud");
    for (const id of ids) {
      const text = await readFile(`${PATTERNS_DIR}${id}.tsx`, "utf8");
      expect(text, id).toContain("export const pattern: MockPattern");
      expect(text, id).toContain(`id: "${id}"`);
    }
  });
});
