import { describe, expect, it } from "vitest";
import { fontCssUrl, licenseUrl, parseFontFaces } from "./font-source.js";

describe("fontCssUrl", () => {
  it("太さが 400 だけなら、太さを書かない", () => {
    const url = new URL(fontCssUrl("DotGothic16", ["400"], "あA"));
    expect(url.searchParams.get("family")).toBe("DotGothic16");
    expect(url.searchParams.get("text")).toBe("あA");
  });

  it("太さが複数なら wght で書く", () => {
    const url = new URL(fontCssUrl("Noto Sans Mono", ["400", "700"], "A"));
    expect(url.searchParams.get("family")).toBe("Noto Sans Mono:wght@400;700");
  });
});

describe("licenseUrl", () => {
  it("既定は family を小文字にして空白を除く", () => {
    expect(licenseUrl("Press Start 2P")).toBe(
      "https://raw.githubusercontent.com/google/fonts/main/ofl/pressstart2p/OFL.txt",
    );
    expect(licenseUrl("M PLUS 1 Code", "mplus1code")).toContain("/ofl/mplus1code/OFL.txt");
  });
});

describe("parseFontFaces", () => {
  it("@font-face ごとに、太さ・URL・拡張子を取る", () => {
    const css = `
@font-face {
  font-family: 'Noto Sans Mono';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/a.ttf) format('truetype');
}
@font-face {
  font-family: 'Noto Sans Mono';
  font-weight: 700;
  src: url(https://fonts.gstatic.com/b.woff2) format('woff2');
}`;
    expect(parseFontFaces(css)).toEqual([
      { weight: "400", url: "https://fonts.gstatic.com/a.ttf", extension: "ttf" },
      { weight: "700", url: "https://fonts.gstatic.com/b.woff2", extension: "woff2" },
    ]);
  });

  it("src の無いものは飛ばす", () => {
    expect(parseFontFaces("@font-face { font-weight: 400; }")).toEqual([]);
  });
});
