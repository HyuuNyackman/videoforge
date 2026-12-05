import { describe, expect, it } from "vitest";
import {
  CANVAS,
  SIZES,
  SUBTITLE_CLEARANCE,
  overlaps,
  panelKind,
  segmentLayout,
  subtitleRows,
  type Layout,
  type PanelKind,
} from "./layout.js";

const layouts: Layout[] = ["landscape", "portrait"];
const kinds = Object.keys(SUBTITLE_CLEARANCE) as PanelKind[];

describe("字幕を出さないときの配置", () => {
  it("部品の領域が、字幕の領域のぶん広がる。下端は動画の下から決まった余白", () => {
    const withBand = segmentLayout({ layout: "portrait", kind: "versus", subtitleLines: 2 });
    const without = segmentLayout({
      layout: "portrait",
      kind: "versus",
      subtitleLines: 2,
      noSubtitle: true,
    });
    expect(without.panel.height).toBeGreaterThan(withBand.panel.height);
    expect(without.panel.y).toBe(withBand.panel.y);
    expect(without.panel.y + without.panel.height).toBe(
      CANVAS.portrait.height - SIZES.portrait.subtitleBottom,
    );
  });
});

describe("segmentLayout", () => {
  for (const layout of layouts) {
    for (const kind of kinds) {
      for (const subtitleLines of [1, 2, 3]) {
        for (const heading of [undefined, "見出し"]) {
          it(`${layout}・${kind}・字幕 ${subtitleLines} 行${heading ? "・見出しあり" : ""}で、字幕と部品が重ならない`, () => {
            const place = segmentLayout({ layout, kind, heading, subtitleLines });
            expect(overlaps(place.panel, place.subtitle)).toBe(false);
            if (place.heading) {
              expect(overlaps(place.heading, place.panel)).toBe(false);
              expect(overlaps(place.heading, place.subtitle)).toBe(false);
            }
            const { width, height } = CANVAS[layout];
            for (const rect of [place.panel, place.subtitle]) {
              expect(rect.x).toBeGreaterThanOrEqual(0);
              expect(rect.x + rect.width).toBeLessThanOrEqual(width);
              expect(rect.y).toBeGreaterThanOrEqual(0);
              expect(rect.y + rect.height).toBeLessThanOrEqual(height);
            }
            // 字幕の下端は、いつも同じ位置
            expect(place.subtitle.y + place.subtitle.height).toBe(
              height - SIZES[layout].subtitleBottom,
            );
          });
        }
      }
    }
  }

  it("字幕の行が増えると、部品の領域は縮む", () => {
    const one = segmentLayout({ layout: "landscape", kind: "bullets", subtitleLines: 1 });
    const three = segmentLayout({ layout: "landscape", kind: "bullets", subtitleLines: 3 });
    expect(three.panel.height).toBeLessThan(one.panel.height);
    expect(three.subtitle.height).toBeGreaterThan(one.subtitle.height);
  });

  it("字幕と部品のあいだに、部品ごとの余白がある", () => {
    for (const kind of kinds) {
      const place = segmentLayout({ layout: "landscape", kind, subtitleLines: 3 });
      expect(place.subtitle.y - (place.panel.y + place.panel.height)).toBe(
        SUBTITLE_CLEARANCE[kind],
      );
    }
  });

  it("長い見出しは折り返し、その分だけ部品の領域が下がる", () => {
    const short = segmentLayout({
      layout: "portrait",
      kind: "bullets",
      heading: "短い",
      subtitleLines: 2,
    });
    const long = segmentLayout({
      layout: "portrait",
      kind: "bullets",
      heading: "とても長い見出しで、縦の画面では何行かに折り返されます",
      subtitleLines: 2,
    });
    expect(long.headingRows.length).toBeGreaterThan(1);
    expect(long.panel.y).toBeGreaterThan(short.panel.y);
  });

  it("実際の字幕の最大行数でも、重ならない (Shorts は 15 字幅で行が増える)", () => {
    const text =
      "重みデータが公開されているため、手元の環境や自社のサーバーで動かして利用できます。";
    const lines = subtitleRows(text, "portrait").length;
    const place = segmentLayout({ layout: "portrait", kind: "topicCard", subtitleLines: lines });
    expect(overlaps(place.panel, place.subtitle)).toBe(false);
  });
});

describe("panelKind", () => {
  it("カードの部品と指定なしは、題材のカード", () => {
    expect(panelKind(undefined)).toBe("topicCard");
    expect(panelKind({ component: "repoCard" })).toBe("topicCard");
    expect(panelKind({ component: "articleCard" })).toBe("topicCard");
    expect(panelKind({ component: "stat", value: "1", label: "a" })).toBe("stat");
  });
});
