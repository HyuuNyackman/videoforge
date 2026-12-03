import { describe, expect, it } from "vitest";
import { decideRobots, parseRobots, patternMatches } from "./robots.js";

const base = {
  agent: "videoforge",
  aiCrawlers: ["GPTBot", "ClaudeBot"],
  contentUsageDenied: ["ai-use"],
  contentSignalDenied: ["ai-input"],
};
const decide = (text: string, path = "/articles/a") =>
  decideRobots(parseRobots(text), { ...base, path });

describe("パターン", () => {
  it("* と $ を扱う", () => {
    expect(patternMatches("/a*c", "/abxc/d")).toBe(true);
    expect(patternMatches("/a$", "/a")).toBe(true);
    expect(patternMatches("/a$", "/ab")).toBe(false);
    expect(patternMatches("/a", "/abc")).toBe(true);
  });
});

describe("decideRobots", () => {
  it("合うグループがなければ * を使い、名乗りは大文字小文字を区別しない", () => {
    expect(decide("User-agent: *\nDisallow: /articles/").deniedBy).toBe("robots-disallow");
    expect(decide("User-agent: VideoForge\nDisallow: /\n\nUser-agent: *\nAllow: /").deniedBy).toBe(
      "robots-disallow",
    );
    // 名乗りのグループがあれば * は見ない
    expect(decide("User-agent: videoforge\nAllow: /\n\nUser-agent: *\nDisallow: /").deniedBy).toBe(
      undefined,
    );
  });

  it("いちばん長く合う規則が決め、同じ長さなら許可が勝つ", () => {
    const text = "User-agent: *\nDisallow: /articles/\nAllow: /articles/a";
    expect(decide(text).deniedBy).toBeUndefined();
    expect(decide(text, "/articles/b").deniedBy).toBe("robots-disallow");
    expect(decide("User-agent: *\nDisallow: /x\nAllow: /x", "/x").deniedBy).toBeUndefined();
  });

  it("空の Disallow は制限なし", () => {
    expect(decide("User-agent: *\nDisallow:").deniedBy).toBeUndefined();
  });

  it("AI のクローラのグループが禁じていれば取らない", () => {
    expect(decide("User-agent: gptbot\nDisallow: /\n\nUser-agent: *\nAllow: /").deniedBy).toBe(
      "robots-ai-crawler",
    );
    expect(decide("User-agent: GPTBot\nDisallow: /private/").deniedBy).toBeUndefined();
  });

  it("Content-Usage と Content-Signal で取らない", () => {
    expect(decide("User-agent: *\nContent-Usage: ai-use=n").deniedBy).toBe("content-usage");
    expect(decide("User-agent: *\nContent-Usage: /articles/ ai-use=n", "/x").deniedBy).toBe(
      undefined,
    );
    expect(decide("User-agent: *\nContent-Usage: /articles/ ai-use=n").deniedBy).toBe(
      "content-usage",
    );
    expect(decide("User-agent: *\nContent-Signal: search=yes, ai-input=no").deniedBy).toBe(
      "content-signal",
    );
    expect(
      decide("User-agent: *\nContent-Signal: search=yes, ai-input=yes").deniedBy,
    ).toBeUndefined();
  });

  it("Crawl-delay を返す", () => {
    expect(decide("User-agent: *\nCrawl-delay: 5").crawlDelaySec).toBe(5);
  });

  it("コメント・BOM・複数の User-agent 行を読む", () => {
    const text = "﻿User-agent: a # x\nuser-agent: videoforge\nDisallow: / # all";
    expect(decide(text).deniedBy).toBe("robots-disallow");
  });
});
