import { describe, expect, it } from "vitest";
import { textWidth, wrapSubtitle } from "./subtitle.js";

const NO_START = /^[、。，．,.!?！？）」』】〉》〕\])}ー]/u;

describe("wrapSubtitle", () => {
  it("上限に収まる文は 1 行のまま", () => {
    expect(wrapSubtitle("今日は短い文です。", 20)).toEqual(["今日は短い文です。"]);
  });

  it("長い文は上限の幅で、語の区切りで折れる", () => {
    const text = "この記事では新しいデータベースの仕組みと使い方をわかりやすく解説していきます。";
    const lines = wrapSubtitle(text, 14);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe(text);
    for (const line of lines) expect(textWidth(line)).toBeLessThanOrEqual(14);
  });

  it("行末に 1 文字だけ残らない", () => {
    for (let max = 6; max <= 20; max++) {
      const text = "今日はコンテナの基本的な考え方を順番に見ていきましょう。";
      const lines = wrapSubtitle(text, max);
      for (const line of lines) expect(textWidth(line)).toBeGreaterThan(1);
    }
  });

  it("行頭に句読点や閉じ括弧が来ない", () => {
    const text =
      "これは「とても長い引用の文です」、そして次の文も続きます。さらに（補足）もあります。";
    for (let max = 5; max <= 20; max++) {
      for (const line of wrapSubtitle(text, max)) expect(line).not.toMatch(NO_START);
    }
  });

  it("英単語の途中では折れない", () => {
    const text = "今日は Kubernetes の話をします。Kubernetes は便利です。";
    for (let max = 8; max <= 20; max++) {
      const lines = wrapSubtitle(text, max);
      expect(lines.join("").replace(/ /g, "")).toBe(text.replace(/ /g, ""));
      const found = lines.join("\n").match(/Kubernetes/g) ?? [];
      expect(found).toHaveLength(2);
    }
  });

  it("語尾の途中ではなく文節の区切りで折れる", () => {
    expect(wrapSubtitle("動画の流れを確かめるときに使えます。", 15)).toEqual([
      "動画の流れを確かめるときに",
      "使えます。",
    ]);
  });

  it("空の文は行なし", () => {
    expect(wrapSubtitle("", 10)).toEqual([]);
  });
});

describe("文節を割らない折り返し", () => {
  const title = "Amazon Ergoとは？高速・低コストなオープンウェイトモデルの特徴と注意点を解説";

  it("「高速・低コストな」は、どの幅でも途中で切れない", () => {
    for (let max = 8; max <= 30; max++) {
      for (const line of wrapSubtitle(title, max)) {
        expect(line).not.toMatch(/低$/);
        expect(line).not.toMatch(/^コスト/);
        expect(line).not.toMatch(/・$/);
        expect(line).not.toMatch(/^・/);
      }
      expect(wrapSubtitle(title, max).join("").replace(" ", "")).toBe(title.replace(" ", ""));
    }
  });

  it("1 字の漢字・カタカナは、前後の語につなげる (注意点・ウェイト)", () => {
    for (let max = 8; max <= 30; max++) {
      for (const line of wrapSubtitle(title, max)) {
        expect(line).not.toMatch(/^点/);
        expect(line).not.toMatch(/^ト/);
      }
    }
  });

  it("サムネイルの幅 (1140px、字 100px) の折り返しで「低コスト」が割れない", () => {
    expect(wrapSubtitle(title, 1140 / 100)).toContain("高速・低コストな");
  });
});
