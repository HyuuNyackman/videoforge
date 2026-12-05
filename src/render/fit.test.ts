import { describe, expect, it } from "vitest";
import { clampRows, fitCode, hardWrap, pickSize, wrapCode, wrapToWidth } from "./fit.js";
import { textWidth } from "./subtitle.js";

describe("hardWrap / wrapToWidth", () => {
  it("切れ目のない長い語 (URL) を、文字の途中で折って幅に収める", () => {
    const rows = wrapToWidth("https://example.com/a/very/long/path/that/does/not/break", 400, 40);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(textWidth(row) * 40).toBeLessThanOrEqual(400);
    expect(rows.join("")).toBe("https://example.com/a/very/long/path/that/does/not/break");
  });

  it("幅に収まる行はそのまま", () => {
    expect(hardWrap(["短い"], 10)).toEqual(["短い"]);
  });
});

describe("clampRows", () => {
  it("行数を超えたら最後の行を … で終える", () => {
    expect(clampRows(["あいう", "えおか", "きくけ"], 2, 4)).toEqual(["あいう", "えおか…"]);
  });
  it("収まるなら変えない", () => {
    expect(clampRows(["a"], 2, 4)).toEqual(["a"]);
  });
});

describe("pickSize", () => {
  it("収まる最も大きい字を選び、どれも収まらなければ最小", () => {
    expect(pickSize([20, 40, 30], (s) => s <= 30)).toBe(30);
    expect(pickSize([20, 40, 30], () => false)).toBe(20);
  });
});

describe("コードの表示", () => {
  it("長い行は、文字で折って幅に収める", () => {
    const rows = wrapCode("a".repeat(100), 600, 30);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.join("")).toBe("a".repeat(100));
    for (const row of rows) expect(row.length * 0.6 * 30).toBeLessThanOrEqual(600);
  });

  it("領域に収まる最も大きい字を選ぶ", () => {
    const fitted = fitCode("a\nb\nc", {
      widthPx: 800,
      heightPx: 300,
      fontSizes: [40, 30, 20],
      lineHeight: 1.5,
    });
    expect(fitted).toEqual({ fontSize: 40, rows: ["a", "b", "c"] });
  });

  it("最小の字でも収まらなければ、あふれる行を省いて … を付ける", () => {
    const code = Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\n");
    const fitted = fitCode(code, { widthPx: 800, heightPx: 200, fontSizes: [20], lineHeight: 1.5 });
    expect(fitted.rows).toHaveLength(Math.floor(200 / 30));
    expect(fitted.rows.at(-1)?.endsWith("…")).toBe(true);
  });
});

describe("折り返しは、語の途中で折らない", () => {
  it("助詞の後ろで折り、「悪/い更新」のような折れ方をしない", () => {
    expect(wrapToWidth("人気の部品に悪い更新", 360, 72)).toEqual(["人気の", "部品に悪い", "更新"]);
    expect(wrapToWidth("悪い更新に注意しましょう", 360, 72)[0]).toBe("悪い更新に");
  });

  it("1 語が行に入らないときは、行数で等分し、行頭に小さい仮名や長音を置かない", () => {
    const rows = hardWrap(["注意しましょう"], 5);
    expect(rows).toEqual(["注意しま", "しょう"]);
    for (const row of hardWrap(["ああああああいゃゃゃ"], 5))
      expect(row).not.toMatch(/^[ゃゅょっー]/u);
  });
});
