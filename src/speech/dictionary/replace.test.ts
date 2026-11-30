import { describe, expect, it } from "vitest";
import { applyReplacements } from "./replace.js";
import { parsePronunciationDictionary } from "./schema.js";

const { entries } = parsePronunciationDictionary({
  version: 1,
  entries: [
    { surface: "Node.js", reading: "ノードジェーエス", mode: "replace" },
    { surface: "C++", reading: "シープラスプラス", mode: "replace" },
    { surface: "C", reading: "シー", mode: "replace" },
    { surface: "CLI", reading: "シーエルアイ", accentType: 0 },
  ],
});

describe("applyReplacements", () => {
  it("mode が replace の語だけを置き換える", () => {
    expect(applyReplacements("Node.js の CLI を使う", entries)).toBe(
      "ノードジェーエス の CLI を使う",
    );
  });

  it("大文字・小文字を区別しない", () => {
    expect(applyReplacements("node.JS が速い", entries)).toBe("ノードジェーエス が速い");
  });

  it("長い表記を先に当てる (C++ が C に食われない)", () => {
    expect(applyReplacements("C++ と C の違い", entries)).toBe("シープラスプラス と シー の違い");
  });

  it("英数字が続く別の語は置き換えない", () => {
    expect(applyReplacements("Node.jsx と Cache", entries)).toBe("Node.jsx と Cache");
  });

  it("同じ語を何度でも置き換え、置き換え結果は再び置き換えない", () => {
    expect(applyReplacements("Node.js、Node.js。", entries)).toBe(
      "ノードジェーエス、ノードジェーエス。",
    );
  });

  it("置き換える語がなければ文をそのまま返す", () => {
    expect(applyReplacements("こんにちは", [])).toBe("こんにちは");
  });
});
