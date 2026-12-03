import { describe, expect, it } from "vitest";
import {
  breakCaption,
  captionCoverage,
  captionLength,
  cleanCaption,
  cleanHighlights,
  fallbackCaption,
  highlightMask,
} from "./caption.js";
import { fitCaption, markRows, maxCaptionRows } from "./caption-layout.js";

const NARRATION =
  "戻ってきた 3 つの差分を比べて、外れたものを捨て、残りを全体のモデルにまとめます。";

describe("テロップの検査", () => {
  it("字数は空白と改行を数えない", () => {
    expect(captionLength("3 つの差分を比べて\n外れ値は捨てる")).toBe(16);
  });

  it("句読点は取り除き、語りと合うテロップは使える", () => {
    expect(cleanCaption("3 つの差分を比べて、\n外れ値は捨てる。", NARRATION)).toBe(
      "3 つの差分を比べて\n外れ値は捨てる",
    );
  });

  it("上限を超える・3 行以上・空・語りにない語が多いものは使えない", () => {
    expect(cleanCaption("a".repeat(30), "a".repeat(30))).toBeUndefined();
    expect(cleanCaption("差分を比べて\n外れ値を捨てて\nまとめる", NARRATION)).toBeUndefined();
    expect(cleanCaption("  ", NARRATION)).toBeUndefined();
    expect(cleanCaption("量子コンピュータで高速化", NARRATION)).toBeUndefined();
  });

  it("語りとの字の重なりを割合で出す", () => {
    expect(captionCoverage("差分を比べて", NARRATION)).toBe(1);
    expect(captionCoverage("量子", NARRATION)).toBe(0);
  });

  it("予備のテロップは、句読点を除き、上限に収める", () => {
    const text = fallbackCaption(NARRATION, 24);
    expect(text).not.toMatch(/[、。]/u);
    expect(captionLength(text)).toBeLessThanOrEqual(24);
    expect(text.split("\n").length).toBeLessThanOrEqual(2);
  });

  it("予備のテロップは、最初の文が長すぎるときは字を切って … を付ける", () => {
    const text = fallbackCaption("あ".repeat(60), 24);
    expect(captionLength(text)).toBeLessThanOrEqual(24);
    expect(text).toContain("…");
  });

  it("長い 1 行は 2 行に割る", () => {
    expect(breakCaption("あいうえおかきくけこさしすせそ").split("\n")).toHaveLength(2);
    expect(breakCaption("短い")).toBe("短い");
  });
});

describe("光らせる語", () => {
  it("テロップにある語だけを、最大 2 つ", () => {
    const caption = "3 つの差分を比べて\n外れ値は捨てる";
    expect(cleanHighlights(caption, ["外れ値は捨てる", "ない語", "差分", "比べて"])).toEqual([
      "外れ値は捨てる",
      "差分",
    ]);
  });

  it("改行や空白をまたぐ語も、字ごとの印にできる", () => {
    const caption = "比べて\n外れ値";
    const mask = highlightMask(caption, ["べて外れ"]);
    expect([...caption].filter((_, i) => mask[i]).join("")).toBe("べて外れ");
  });

  it("折った行ごとに、光る区間に分ける", () => {
    const rows = ["3 つの差分を比べて", "外れ値は捨てる"];
    const marked = markRows("3 つの差分を比べて\n外れ値は捨てる", rows, ["外れ値は捨てる"]);
    expect(marked[0]).toEqual([{ text: "3 つの差分を比べて", hot: false }]);
    expect(marked[1]).toEqual([{ text: "外れ値は捨てる", hot: true }]);
  });
});

describe("テロップの帯", () => {
  it("24 字・2 行は、基準の大きさで 2 行に収まる", () => {
    const fit = fitCaption("3 つの差分を比べて\n外れ値は捨てる", 860);
    expect(fit.rows).toHaveLength(2);
    expect(fit.size).toBe(72);
  });

  it("行数は動画の中でいちばん多いものにそろえる", () => {
    expect(maxCaptionRows(["短い", "3 つの差分を比べて\n外れ値は捨てる"], 940)).toBe(2);
    expect(maxCaptionRows(["短い"], 940)).toBe(1);
  });
});
