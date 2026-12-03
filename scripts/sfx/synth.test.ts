import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SFX_NAMES } from "../../src/render/sfx.js";
import { SAMPLE_RATE, encodeWav, seededRandom, synthesize } from "./synth.js";

describe("効果音の合成", () => {
  it("乱数は、同じ種なら同じ並び", () => {
    const a = seededRandom(5);
    const b = seededRandom(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it.each(SFX_NAMES)("%s は、無音でも割れてもいない 16 bit の音", (name) => {
    const samples = synthesize(name);
    expect(samples.length).toBeGreaterThan(SAMPLE_RATE * 0.03);
    expect(samples.every((s) => Number.isFinite(s))).toBe(true);
    const peak = Math.max(...samples.map(Math.abs));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(0.9 + 1e-6);
    // 終わりは無音に近い (ぷつっと切れない)
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.01);
  });

  it.each(SFX_NAMES)("%s は、置いてあるファイルと同じ音 (作り直しても変わらない)", (name) => {
    const made = encodeWav(synthesize(name));
    const kept = readFileSync(
      new URL(`../../src/render/remotion/sfx/${name}.wav`, import.meta.url),
    );
    expect(kept.byteLength).toBe(made.byteLength);
    const view = new DataView(kept.buffer, kept.byteOffset, kept.byteLength);
    const mine = new DataView(made.buffer, made.byteOffset, made.byteLength);
    let worst = 0;
    for (let at = 44; at < kept.byteLength; at += 2) {
      worst = Math.max(worst, Math.abs(view.getInt16(at, true) - mine.getInt16(at, true)));
    }
    expect(worst).toBeLessThanOrEqual(2);
  });
});
