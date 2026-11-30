import { describe, expect, it } from "vitest";
import { githubRepoKey, keyForUrl, normalizeUrl } from "./keys.js";

describe("githubRepoKey", () => {
  it.each([
    ["https://github.com/Vercel/Next.js", "github:vercel/next.js"],
    ["https://www.github.com/a/b/", "github:a/b"],
    ["https://github.com/a/b.git", "github:a/b"],
  ])("%s → %s", (url, key) => {
    expect(githubRepoKey(url)).toBe(key);
  });

  it.each([
    "https://github.com/topics/rust",
    "https://github.com/a",
    "https://github.com/a/b/issues/1",
    "https://example.com/a/b",
    "https://gist.github.com/a/b",
    "not a url",
  ])("%s はリポジトリではない", (url) => {
    expect(githubRepoKey(url)).toBeUndefined();
  });
});

describe("keyForUrl", () => {
  it("リポジトリ以外は正規化した URL と指定の種類", () => {
    expect(keyForUrl("https://Example.com/post/?utm_source=x&id=1#top", "article")).toEqual({
      key: "https://example.com/post/?id=1",
      kind: "article",
    });
    expect(normalizeUrl("https://example.com/a/")).toBe("https://example.com/a");
  });
  it("リポジトリは kind が repo になる", () => {
    expect(keyForUrl("https://github.com/a/b", "news")).toEqual({
      key: "github:a/b",
      kind: "repo",
    });
  });
});
