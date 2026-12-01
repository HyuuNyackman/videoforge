import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { parseExcludeConfig } from "./exclude.js";

it("config/exclude.json は設定として正しい", async () => {
  const raw = JSON.parse(
    await readFile(new URL("../../config/exclude.json", import.meta.url), "utf8"),
  );
  expect(parseExcludeConfig(raw)).toMatchObject({ keys: ["github:trustno1-coder/victory-nvidia"] });
});
