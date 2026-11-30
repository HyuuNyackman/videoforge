import { describe, expect, it } from "vitest";
import {
  PronunciationError,
  countMora,
  loadPronunciationDictionary,
  parsePronunciationDictionary,
} from "./schema.js";

const dict = (...entries: object[]) => ({ version: 1, entries });

describe("parsePronunciationDictionary", () => {
  it("既定値を補う", () => {
    const parsed = parsePronunciationDictionary(
      dict({ surface: "CLI", reading: "シーエルアイ", accentType: 0 }),
    );
    expect(parsed.entries[0]).toEqual({
      surface: "CLI",
      reading: "シーエルアイ",
      accentType: 0,
      wordType: "PROPER_NOUN",
      priority: 5,
      mode: "dict",
    });
  });

  it("カタカナ以外の読みは落ちる", () => {
    for (const reading of ["しーえるあい", "CLI", "シー エルアイ", "シーエルアイ。"]) {
      expect(() =>
        parsePronunciationDictionary(dict({ surface: "CLI", reading, accentType: 0 })),
      ).toThrow(PronunciationError);
    }
  });

  it("モーラ数を超えるアクセントは落ちる", () => {
    // 「リモーション」は 5 モーラ
    expect(() =>
      parsePronunciationDictionary(
        dict({ surface: "Remotion", reading: "リモーション", accentType: 6 }),
      ),
    ).toThrow(/モーラ数 \(5\)/);
    expect(() =>
      parsePronunciationDictionary(
        dict({ surface: "Remotion", reading: "リモーション", accentType: 5 }),
      ),
    ).not.toThrow();
  });

  it("表記の重なりは落ちる (大文字・小文字・全角を区別しない)", () => {
    expect(() =>
      parsePronunciationDictionary(
        dict(
          { surface: "Git", reading: "ギット", accentType: 1 },
          { surface: "git", reading: "ギット", accentType: 1 },
        ),
      ),
    ).toThrow(/重なっています/);
    expect(() =>
      parsePronunciationDictionary(
        dict(
          { surface: "AI", reading: "エーアイ", accentType: 0 },
          { surface: "ＡＩ", reading: "エーアイ", accentType: 0 },
        ),
      ),
    ).toThrow(/重なっています/);
  });

  it("dict では accentType が要り、replace では指定できない", () => {
    expect(() =>
      parsePronunciationDictionary(dict({ surface: "CLI", reading: "シーエルアイ" })),
    ).toThrow(/accentType/);
    expect(() =>
      parsePronunciationDictionary(
        dict({ surface: "Node.js", reading: "ノードジェーエス", mode: "replace", accentType: 0 }),
      ),
    ).toThrow(/replace/);
  });

  it("エンジンが受け付けない表記・品詞・優先度・未知のキーは落ちる", () => {
    const base = { reading: "エー", accentType: 0 };
    for (const bad of [
      { surface: "a,b" },
      { surface: "a\nb" },
      { surface: "A", wordType: "LOCATION_NAME" },
      { surface: "A", priority: 11 },
      { surface: "A", extra: 1 },
    ]) {
      expect(() => parsePronunciationDictionary(dict({ ...base, ...bad }))).toThrow(
        PronunciationError,
      );
    }
  });

  it("小さい仮名の連続は落ちる", () => {
    expect(() =>
      parsePronunciationDictionary(dict({ surface: "X", reading: "キャャ", accentType: 0 })),
    ).toThrow(/小さい仮名/);
  });
});

describe("countMora", () => {
  it("拗音・長音・促音を数える", () => {
    expect(countMora("リモーション")).toBe(5);
    expect(countMora("ジェイソン")).toBe(4);
    expect(countMora("キャット")).toBe(3);
    expect(countMora("ティーシーピー")).toBe(6);
  });
});

describe("config/pronunciation.json", () => {
  it("検査を通り、50〜100 語ある", async () => {
    const parsed = await loadPronunciationDictionary("config/pronunciation.json");
    expect(parsed.entries.length).toBeGreaterThanOrEqual(50);
    expect(parsed.entries.length).toBeLessThanOrEqual(100);
    const surfaces = parsed.entries.map((e) => e.surface.toLowerCase());
    expect(surfaces).toEqual([...surfaces].sort());
  });

  it("ファイルがないときは PronunciationError", async () => {
    await expect(loadPronunciationDictionary("config/none.json")).rejects.toThrow(
      PronunciationError,
    );
  });
});
