import { describe, expect, it } from "vitest";
import { DEFAULT_BGM_VOLUME, chooseBgm } from "./bgm.js";

describe("BGM の切り替え", () => {
  it("無効なら BGM なし", () => {
    expect(chooseBgm({ enabled: false, files: ["a.mp3"] }, "k")).toBeUndefined();
  });

  it("ファイルがなければ BGM なし", () => {
    expect(chooseBgm({ enabled: true, files: [] }, "k")).toBeUndefined();
  });

  it("有効なら 1 曲を選び、同じキーは同じ曲", () => {
    const settings = { enabled: true, files: ["a.mp3", "b.mp3", "c.mp3"] };
    const first = chooseBgm(settings, "owner/repo");
    expect(first).toEqual({ file: expect.stringMatching(/\.mp3$/), volume: DEFAULT_BGM_VOLUME });
    expect(chooseBgm(settings, "owner/repo")).toEqual(first);
    const used = new Set(Array.from({ length: 30 }, (_, i) => chooseBgm(settings, `k${i}`)!.file));
    expect(used.size).toBe(3);
  });
});
