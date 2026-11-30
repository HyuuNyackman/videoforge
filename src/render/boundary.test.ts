import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function lint(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-imports");
}

describe("src/render/ の import の境界", () => {
  it.each([
    ["src/render/a.ts", 'import { x } from "../core/index.js";\nconsole.log(x);\n'],
    ["src/render/a.ts", 'import type { T } from "../cli/main.js";\nexport type U = T;\n'],
    ["src/render/a.ts", 'export * from "../core/types.js";\n'],
    ["src/render/remotion/a.ts", 'import { x } from "../../core/index.js";\nconsole.log(x);\n'],
    [
      "src/render/remotion/a.ts",
      'import { x } from "../../../src/core/index.js";\nconsole.log(x);\n',
    ],
    ["src/render/a/b/c.ts", 'import { x } from "../../../core/index.js";\nconsole.log(x);\n'],
    ["src/render/a.ts", 'import { x } from "src/core/index.js";\nconsole.log(x);\n'],
    ["src/render/remotion/a.tsx", 'import { x } from "../../core/index.js";\nconsole.log(x);\n'],
  ])("%s から外への import は落ちる: %s", async (file, code) => {
    expect((await lint(file, code)).length).toBeGreaterThan(0);
  });

  it.each([
    ["src/render/a.ts", 'import { RenderInput } from "./schema.js";\nconsole.log(RenderInput);\n'],
    [
      "src/render/remotion/a.ts",
      'import { RenderInput } from "../schema.js";\nconsole.log(RenderInput);\n',
    ],
    [
      "src/render/a.ts",
      'import { z } from "zod";\nimport { join } from "node:path";\nconsole.log(z, join);\n',
    ],
    // src/render/ の外は対象外 (描画のスキーマを import する向き)
    [
      "src/cli/a.ts",
      'import { RenderInput } from "../render/schema.js";\nconsole.log(RenderInput);\n',
    ],
    [
      "src/render/remotion/a.tsx",
      'import { RenderInput } from "../schema.js";\nconsole.log(RenderInput);\n',
    ],
  ])("%s の許される import は通る", async (file, code) => {
    expect(await lint(file, code)).toEqual([]);
  });
});
