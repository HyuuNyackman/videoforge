import { describe, expect, it } from "vitest";
import { PocResult } from "./result-schema.js";

function valid() {
  return {
    schemaVersion: 1,
    measuredAt: "2026-11-30T00:00:00.000Z",
    environment: {
      platform: "linux",
      arch: "x64",
      cpuModel: "cpu",
      logicalCores: 4,
      availableParallelism: 2,
      totalMemoryMb: 16000,
      nodeVersion: "v26.0.0",
      ci: false,
    },
    sample: { lineCount: 34, characters: 1382 },
    voicevox: {
      image: "voicevox/voicevox_engine:cpu-0.26.2",
      cpus: null,
      pullMs: 1000,
      startMs: 5000,
      synthesisMs: 60000,
      lineCount: 34,
      audioSec: 240.5,
      rtf: 0.25,
      peakContainerMemoryMb: 1500.5,
    },
    render: {
      width: 1920,
      height: 1080,
      fps: 30,
      durationSec: 250,
      concurrency: null,
      browserMs: 100,
      bundleMs: 8000,
      renderMs: 600000,
      outputBytes: 12345678,
      peakMemoryMb: 3000,
    },
    totalMs: 700000,
  };
}

describe("PocResult", () => {
  it("正しい結果が通る", () => {
    expect(PocResult.safeParse(valid()).success).toBe(true);
  });

  it("VOICEVOX を使わない結果 (voicevox が null) が通る", () => {
    expect(PocResult.safeParse({ ...valid(), voicevox: null }).success).toBe(true);
  });

  it.each(["environment", "sample", "voicevox", "render", "totalMs", "schemaVersion"])(
    "%s が欠けると落ちる",
    (key) => {
      const r: Record<string, unknown> = valid();
      delete r[key];
      expect(PocResult.safeParse(r).success).toBe(false);
    },
  );

  it("型違い・範囲外が落ちる", () => {
    const a = valid();
    (a.render as { renderMs: unknown }).renderMs = "600";
    expect(PocResult.safeParse(a).success).toBe(false);
    const b = valid();
    b.render.renderMs = -1;
    expect(PocResult.safeParse(b).success).toBe(false);
    const c = valid();
    c.measuredAt = "昨日";
    expect(PocResult.safeParse(c).success).toBe(false);
    const d = valid();
    (d as { schemaVersion: number }).schemaVersion = 2;
    expect(PocResult.safeParse(d).success).toBe(false);
  });
});
