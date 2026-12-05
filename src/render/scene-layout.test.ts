import { describe, expect, it } from "vitest";
import { hookLayout, networkLayout, outroRing, wrapChips } from "./scene-layout.js";

const W = 940;
const H = 1100;

describe("場面の配置", () => {
  it.each([true, false])("つかみ (補助 %s) は領域に収まり、題と補助は重ならない", (support) => {
    const layout = hookLayout(W, H, support);
    const rects = [layout.title, ...(layout.support ? [layout.support] : [])];
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(W + 0.001);
      expect(r.y).toBeGreaterThanOrEqual(-0.001);
      expect(r.y + r.height).toBeLessThanOrEqual(H + 0.001);
    }
    if (layout.support) {
      expect(layout.support.y).toBeGreaterThanOrEqual(layout.title.y + layout.title.height);
    }
    expect(layout.support !== null).toBe(support);
  });

  it("題は大きく、補助は題の下に 1 つだけ置く。補助がなければ、題が領域の真ん中", () => {
    const layout = hookLayout(W, H, true);
    expect(layout.title.width).toBe(W);
    expect(layout.title.height).toBeGreaterThanOrEqual(240);
    const alone = hookLayout(W, H, false);
    expect(alone.title.y + alone.title.height / 2).toBeCloseTo(H / 2, 3);
  });

  it("領域が低いと、つかみは縮む", () => {
    expect(hookLayout(W, 400, true).scale).toBeLessThan(1);
    expect(hookLayout(W, 1600, true).scale).toBe(1);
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
