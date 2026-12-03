import { describe, expect, it } from "vitest";
import { hookLayout, networkLayout, outroRing, wrapChips } from "./scene-layout.js";

const W = 940;
const H = 1100;

describe("場面の配置", () => {
  it.each([
    [3, 6, true],
    [1, 1, false],
    [0, 4, true],
    [2, 5, true],
  ])("つかみ (消す %i・灯す %i・題 %s) は領域に収まり、重ならない", (removed, lit, title) => {
    const layout = hookLayout(W, H, removed, lit, title);
    const rects = [...layout.removed, ...layout.lit, ...(layout.title ? [layout.title] : [])];
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(W + 0.001);
      expect(r.y).toBeGreaterThanOrEqual(-0.001);
      expect(r.y + r.height).toBeLessThanOrEqual(H + 0.001);
    }
    rects.forEach((a, i) =>
      rects.slice(i + 1).forEach((b) => {
        const apart =
          a.x + a.width <= b.x + 0.001 ||
          b.x + b.width <= a.x + 0.001 ||
          a.y + a.height <= b.y + 0.001 ||
          b.y + b.height <= a.y + 0.001;
        expect(apart).toBe(true);
      }),
    );
  });

  it("題は領域の真ん中に大きく置き、古いものは上、新しいものは下になる", () => {
    const layout = hookLayout(W, H, 1, 4, true);
    const title = layout.title!;
    expect(title.y + title.height / 2).toBeCloseTo(H / 2, 3);
    expect(title.width).toBe(W);
    expect(title.height).toBeGreaterThanOrEqual(240);
    for (const r of layout.removed) expect(r.y + r.height).toBeLessThan(title.y);
    for (const r of layout.lit) expect(r.y).toBeGreaterThan(title.y + title.height);
  });

  it("領域が低いと、つかみは縮む", () => {
    expect(hookLayout(W, 600, 3, 6, true).scale).toBeLessThan(1);
    expect(hookLayout(W, 1600, 3, 6, true).scale).toBe(1);
  });

  it.each([2, 3, 5, 7])("つながり (節点 %i) は、ラベルを含めて領域に収まる", (count) => {
    const labelWidth = 330;
    const layout = networkLayout(W, H, count, labelWidth, 32);
    expect(layout.nodes).toHaveLength(count);
    expect(layout.nodes[0]).toEqual({ x: W / 2, y: H / 2 });
    for (const p of layout.nodes) {
      expect(p.x - Math.max(layout.radius, labelWidth / 2)).toBeGreaterThanOrEqual(-0.001);
      expect(p.x + Math.max(layout.radius, labelWidth / 2)).toBeLessThanOrEqual(W + 0.001);
      expect(p.y - layout.radius).toBeGreaterThanOrEqual(-0.001);
      expect(p.y + layout.radius + layout.labelHeight).toBeLessThanOrEqual(H + 0.001);
    }
  });

  it("締めの節点は、領域の中に並ぶ", () => {
    for (const p of outroRing(W, H, 12)) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(W);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(H);
    }
  });

  it("チップは、行の幅に収まるよう折り返し、行ごとに中央にそろえる", () => {
    const widths = [300, 300, 300, 300];
    const placed = wrapChips(widths, 940, 22);
    expect(Math.max(...placed.map((p) => p.row))).toBe(1);
    for (const [i, p] of placed.entries()) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + widths[i]!).toBeLessThanOrEqual(940);
    }
    const row0 = placed.filter((p) => p.row === 0);
    expect(row0[0]!.x + (940 - (row0[row0.length - 1]!.x + 300))).toBeCloseTo(row0[0]!.x * 2);
  });
});
