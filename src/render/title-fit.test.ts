import { describe, expect, it } from "vitest";
import { fitTitle } from "./title-fit.js";

const options = { widthPx: 1000, fontSizes: [100, 80, 60], maxLines: 3 };

describe("fitTitle", () => {
  it("短い題は、いちばん大きい字で 1 行にする", () => {
    expect(fitTitle("動作確認用の台本", options)).toEqual({
      fontSize: 100,
      lines: ["動作確認用の台本"],
    });
  });

  it("長い題は、字を小さくして行数に収める", () => {
    const result = fitTitle("あ".repeat(30) + "題", options);
    expect(result.fontSize).toBeLessThan(100);
    expect(result.lines.length).toBeLessThanOrEqual(3);
    expect(result.lines.join("")).toBe("あ".repeat(30) + "題");
  });

  it("最も小さい字でも収まらなければ、末尾を省いて … を付ける", () => {
    const result = fitTitle("漢".repeat(100), options);
    expect(result.fontSize).toBe(60);
    expect(result.lines).toHaveLength(3);
    expect(result.lines[2]!.endsWith("…")).toBe(true);
    expect(result.lines.every((line) => [...line].length <= 17)).toBe(true);
  });
});
