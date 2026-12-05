import { describe, expect, it } from "vitest";
import { actorExtents, mechanismLayout } from "./mechanism-layout.js";
import { AUTH, PIPELINE, TRAINING } from "./mechanism-testing.js";
import {
  MOTION_RULES,
  STAGGER_FRAMES,
  STAGGER_MAX_FRAMES,
  STAGGER_MIN_FRAMES,
  cameraPan,
  dimmedOpacity,
  lead,
  maxConcurrentLeads,
  overflowsArea,
} from "./motion-rules.js";

describe("動きの決まり", () => {
  it("順に出す間隔は、0.15〜0.3 秒の内", () => {
    expect(STAGGER_FRAMES).toBeGreaterThanOrEqual(STAGGER_MIN_FRAMES);
    expect(STAGGER_FRAMES).toBeLessThanOrEqual(STAGGER_MAX_FRAMES);
  });

  it("同じ長さの動きは、間隔が長さの半分以上なら、同時に 2 つまで", () => {
    const stagger = (gap: number) =>
      Array.from({ length: 6 }, (_, i) => lead(i * gap, `x${i}`, MOTION_RULES.leadFrames));
    expect(maxConcurrentLeads(stagger(MOTION_RULES.leadFrames / 2))).toBe(2);
    expect(maxConcurrentLeads(stagger(MOTION_RULES.leadFrames / 4))).toBe(4);
  });

  it("終わりの瞬間に始まる動きは、重ならない", () => {
    expect(maxConcurrentLeads([lead(0, "a", 10), lead(10, "b", 10)])).toBe(1);
  });

  it("主役でないものは、主役が動くあいだだけ少し弱める", () => {
    expect(dimmedOpacity(0)).toBe(1);
    expect(dimmedOpacity(1)).toBe(MOTION_RULES.dimOpacity);
  });
});

describe("カメラ", () => {
  const box = { x0: 100, x1: 300, y0: 100, y1: 300 };

  it("図が画面に収まっていれば、動かさない", () => {
    expect(overflowsArea([box], 1000, 1000)).toBe(false);
    expect(cameraPan([box], 1000, 1000, { x: 100, y: 100 })).toEqual({ x: 0, y: 0 });
  });

  it("収まらないときは、はみ出した分までを、注目する点の側へ動かす", () => {
    const wide = { x0: -50, x1: 1100, y0: 100, y1: 300 };
    expect(overflowsArea([wide], 1000, 1000)).toBe(true);
    // 右へ注目 → 内容を左へ (右のはみ出し 100 まで)。左へ注目 → 右へ (左のはみ出し 50 まで)
    expect(cameraPan([wide], 1000, 1000, { x: 1100, y: 500 }).x).toBe(-100);
    expect(cameraPan([wide], 1000, 1000, { x: -2000, y: 500 }).x).toBe(50);
    expect(cameraPan([wide], 1000, 1000, { x: 600, y: 500 }).x).toBeCloseTo(-30);
    expect(cameraPan([wide], 1000, 1000, { x: 600, y: 500 }).y).toBe(0);
  });

  it("仕組みの 3 つの図は、縦・横の領域に収まり、カメラを動かさない", () => {
    for (const [w, h] of [
      [940, 1180],
      [1500, 800],
    ] as const) {
      for (const fixture of [TRAINING, PIPELINE, AUTH]) {
        const layout = mechanismLayout(fixture.actors, fixture.steps, w, h);
        expect(overflowsArea(actorExtents(layout, fixture.actors), w, h)).toBe(false);
      }
    }
  });
});
