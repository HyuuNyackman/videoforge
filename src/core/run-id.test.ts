import { describe, expect, it } from "vitest";
import { buildRunId, isRunOfDate, jstDate, jstDateDashed } from "./run-id.js";

describe("buildRunId", () => {
  const morning = new Date("2026-11-30T19:17:00Z"); // 日本時間 12/1 04:17

  it("同じ日・同じ題材なら、時刻が違っても同じ値になる", () => {
    const evening = new Date("2026-12-01T10:00:00Z"); // 日本時間 12/1 19:00
    expect(buildRunId(morning, "github:a/b")).toBe(buildRunId(evening, "github:a/b"));
    expect(buildRunId(morning, "github:a/b")).toMatch(/^20261201-[0-9a-f]{8}$/);
  });

  it("題材が違えば変わる", () => {
    expect(buildRunId(morning, "github:a/b")).not.toBe(buildRunId(morning, "github:a/c"));
  });

  it("日付は日本時間で決まる (UTC の日付ではない)", () => {
    expect(jstDate(new Date("2026-11-30T14:59:59Z"))).toBe("20261130");
    expect(jstDate(new Date("2026-11-30T15:00:00Z"))).toBe("20261201");
    expect(jstDateDashed(new Date("2026-11-30T15:00:00Z"))).toBe("2026-12-01");
    expect(buildRunId(new Date("2026-11-30T15:00:00Z"), "k")).not.toBe(
      buildRunId(new Date("2026-11-30T14:59:00Z"), "k"),
    );
  });

  it("ディレクトリ名に使える文字だけで作る", () => {
    expect(buildRunId(morning, "https://example.com/a?b=c&d/e")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("isRunOfDate", () => {
  it("その日の ID と、仮の ID (日付だけ) に当たる", () => {
    expect(isRunOfDate("20261201-abcd1234", "20261201")).toBe(true);
    expect(isRunOfDate("20261201", "20261201")).toBe(true);
    expect(isRunOfDate("20261130-abcd1234", "20261201")).toBe(false);
    expect(isRunOfDate("202612011-x", "20261201")).toBe(false);
  });
});
