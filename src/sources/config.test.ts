import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseFeedsConfig } from "./rss/config.js";

describe("config/feeds.json", () => {
  it("設定として正しく、5 つのフィードを持つ", async () => {
    const raw = JSON.parse(
      await readFile(new URL("../../config/feeds.json", import.meta.url), "utf8"),
    );
    const config = parseFeedsConfig(raw);
    expect(config.feeds.map((f) => f.id)).toEqual([
      "zenn",
      "qiita",
      "hatena-it",
      "github-blog",
      "github-changelog",
    ]);
  });
});
