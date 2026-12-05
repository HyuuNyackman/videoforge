import { describe, expect, it } from "vitest";
import { HOOK, chapterLabel, sceneCharacters, splitSubtitle } from "./content.js";

describe("splitSubtitle", () => {
  it("強調の語と改行で切る", () => {
    expect(splitSubtitle("設定の[[間違い]]を、\n見つける")).toEqual([
      { kind: "text", text: "設定の" },
      { kind: "em", text: "間違い" },
      { kind: "text", text: "を、" },
      { kind: "br" },
      { kind: "text", text: "見つける" },
    ]);
  });

  it("強調も改行も無ければ 1 つ", () => {
    expect(splitSubtitle("道具です。")).toEqual([{ kind: "text", text: "道具です。" }]);
  });

  it("共通の字幕は、強調の語が 1 つ、改行が 1 つ", () => {
    const pieces = splitSubtitle(HOOK.subtitle);
    expect(pieces.filter((p) => p.kind === "em")).toEqual([{ kind: "em", text: "間違い" }]);
    expect(pieces.filter((p) => p.kind === "br")).toHaveLength(1);
  });
});

describe("chapterLabel", () => {
  it("2 桁に揃える", () => {
    expect(chapterLabel(1, 6)).toBe("01/06");
    expect(chapterLabel(12, 12)).toBe("12/12");
  });
});

describe("sceneCharacters", () => {
  it("場面の文字と ASCII を、重複なしで含み、印の [[ ]] と改行を含まない", () => {
    const chars = sceneCharacters();
    for (const c of "設定ミスを実行前に止める間違い今日の題材架空Kumo0123456789/—") {
      expect(chars).toContain(c);
    }
    expect(chars).not.toContain("\n");
    expect(new Set(chars).size).toBe(chars.length);
  });

  it("足す文字も含む", () => {
    expect(sceneCharacters(HOOK, "★")).toContain("★");
  });
});
