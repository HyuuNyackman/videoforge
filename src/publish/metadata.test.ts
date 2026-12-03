import { describe, expect, it } from "vitest";
import { AI_DISCLOSURE, PublishPlan, buildInsertBody } from "./metadata.js";
import { samplePlan } from "./testing.js";

describe("buildInsertBody", () => {
  it.each(["landscape", "shorts"] as const)(
    "%s: 何を渡しても private で、publishAt が入らない",
    (format) => {
      // 悪意のある・間違った入力が紛れ込んでも、読み捨てられる
      const dirty = PublishPlan.parse({
        ...samplePlan(),
        privacyStatus: "public",
        publishAt: "2030-01-01T00:00:00Z",
        status: { privacyStatus: "public", publishAt: "2030-01-01T00:00:00Z" },
      });
      const body = buildInsertBody({
        plan: { ...dirty, privacyStatus: "public", publishAt: "x" } as never,
        format,
        containsSyntheticMedia: false,
        landscapeVideoId: "abc",
        privacyStatus: "public",
        status: { privacyStatus: "unlisted", publishAt: "x" },
      } as never);
      expect(body.status.privacyStatus).toBe("private");
      expect(JSON.stringify(body)).not.toContain("publishAt");
      expect(body.status.selfDeclaredMadeForKids).toBe(false);
    },
  );

  it("概要欄に出典・クレジット・AI の注記が入る", () => {
    const { snippet } = buildInsertBody({
      plan: samplePlan(),
      format: "landscape",
      containsSyntheticMedia: false,
    });
    expect(snippet.description).toContain("新しいライブラリの概要です。");
    expect(snippet.description).toContain("https://github.com/owner/repo");
    expect(snippet.description).toContain("VOICEVOX:ずんだもん");
    expect(snippet.description).toContain(AI_DISCLOSURE);
    expect(snippet.title).toBe("新しいライブラリを解説");
    expect(snippet.categoryId).toBe("28");
  });

  it("クレジットと出典は、本編・Shorts のどちらの概要欄にも入る (動画の中には出さない)", () => {
    for (const format of ["landscape", "shorts"] as const) {
      const { snippet } = buildInsertBody({
        plan: samplePlan({ credits: ["VOICEVOX:青山龍星"] }),
        format,
        containsSyntheticMedia: false,
        landscapeVideoId: "VID123",
      });
      expect(snippet.description).toContain("VOICEVOX:青山龍星");
      expect(snippet.description).toContain("出典:");
      expect(snippet.description).toContain("https://github.com/owner/repo");
    }
  });

  it("Shorts の概要欄に本編の URL が入り、タイトルは Shorts 用", () => {
    const { snippet } = buildInsertBody({
      plan: samplePlan(),
      format: "shorts",
      containsSyntheticMedia: false,
      landscapeVideoId: "VID123",
    });
    expect(snippet.description).toContain("https://www.youtube.com/watch?v=VID123");
    expect(snippet.title).toBe("30 秒で分かる新ライブラリ");
  });

  it("Shorts は本編の ID がないと作れない", () => {
    expect(() =>
      buildInsertBody({ plan: samplePlan(), format: "shorts", containsSyntheticMedia: false }),
    ).toThrow(/本編/);
  });

  it("containsSyntheticMedia は渡した値を送る", () => {
    for (const value of [false, true]) {
      const body = buildInsertBody({
        plan: samplePlan(),
        format: "landscape",
        containsSyntheticMedia: value,
      });
      expect(body.status.containsSyntheticMedia).toBe(value);
    }
  });

  it("< と > を除き、タグの合計の長さを 500 字に収める", () => {
    const body = buildInsertBody({
      plan: samplePlan({
        titles: { landscape: "<b>題名</b>", shorts: "s" },
        tags: Array.from({ length: 40 }, (_, i) => `${"あ".repeat(29)}${i % 10}`),
      }),
      format: "landscape",
      containsSyntheticMedia: false,
    });
    expect(body.snippet.title).toBe("b題名/b");
    expect(body.snippet.tags.join("").length).toBeLessThanOrEqual(500);
    expect(body.snippet.tags.length).toBeLessThan(40);
  });

  it("タイトルが 100 字を超えたら失敗する", () => {
    expect(() =>
      buildInsertBody({
        plan: samplePlan({ titles: { landscape: "あ".repeat(101), shorts: "s" } }),
        format: "landscape",
        containsSyntheticMedia: false,
      }),
    ).toThrow(/タイトル/);
  });
});
