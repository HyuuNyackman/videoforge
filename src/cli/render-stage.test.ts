import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { createRenderStage } from "./render-stage.js";

const input = {
  schemaVersion: 1,
  theme: "auto",
  topic: { kind: "news", title: "t", facts: [] },
  landscape: {
    durationMs: 1000,
    segments: [
      {
        id: "s1",
        startMs: 0,
        durationMs: 1000,
        lines: [{ id: "l1", text: "あ", startMs: 0, durationMs: 1000 }],
      },
    ],
  },
};

async function setup(bgm: object) {
  const runDir = await mkdtemp(join(tmpdir(), "vf-render-stage-"));
  await mkdir(join(runDir, "render-input", "audio"), { recursive: true });
  await mkdir(join(runDir, "render-input", "bgm"), { recursive: true });
  await writeFile(join(runDir, "render-input", "render-input.json"), JSON.stringify(input));
  await writeFile(join(runDir, "render-input", "audio", "l1.wav"), "");
  await writeFile(join(runDir, "render-input", "bgm", "calm.mp3"), "");
  const config = parseConfig({ sources: ["hn"], bgm });
  return { runDir, config };
}

describe("render の段階", () => {
  it("render-input/ を読み、out/ に描かせる。BGM は既定で無し", async () => {
    const { runDir, config } = await setup({});
    const seen: Array<[string, string | undefined]> = [];
    const stage = createRenderStage(async (a) => void seen.push([a.outDir, a.input.bgm?.file]));
    await stage.run({ runId: "r", runDir, config, dryRun: true, log: () => {} });
    expect(seen).toEqual([[join(runDir, "out"), undefined]]);
    expect(stage.inputs).toEqual(["render-input"]);
    expect(stage.outputs).toEqual(["out/landscape.mp4", "out/thumbnail.png"]);
  });

  it("設定で BGM を有効にすると、描画の入力に曲が入る", async () => {
    const { runDir, config } = await setup({ enabled: true, files: ["calm.mp3"] });
    const seen: Array<string | undefined> = [];
    const stage = createRenderStage(async (a) => void seen.push(a.input.bgm?.file));
    await stage.run({ runId: "r", runDir, config, dryRun: true, log: () => {} });
    expect(seen).toEqual(["calm.mp3"]);
  });

  it("設定の効果音が、描画の入力に入る。切ると入らない", async () => {
    const { runDir, config } = await setup({});
    const seen: Array<unknown> = [];
    const stage = createRenderStage(async (a) => void seen.push(a.input.sfx));
    await stage.run({ runId: "r", runDir, config, dryRun: true, log: () => {} });
    const off = parseConfig({ sources: ["hn"], sfx: { enabled: false } });
    await stage.run({ runId: "r", runDir, config: off, dryRun: true, log: () => {} });
    expect(seen).toEqual([{ volume: 0.25, duck: 0.5 }, undefined]);
  });

  it("効果音の設定が変わると、入力のハッシュが変わる", async () => {
    const a = await setup({});
    const stage = createRenderStage(async () => {});
    const ctx = (config: typeof a.config) => ({
      runId: "r",
      runDir: a.runDir,
      config,
      dryRun: true,
      log: () => {},
    });
    const off = parseConfig({ sources: ["hn"], sfx: { enabled: false } });
    expect(stage.hashExtra!(ctx(a.config))).not.toBe(stage.hashExtra!(ctx(off)));
  });

  it("BGM の設定が変わると、入力のハッシュが変わる", async () => {
    const a = await setup({});
    const b = await setup({ enabled: true, files: ["calm.mp3"] });
    const stage = createRenderStage(async () => {});
    const ctx = (s: typeof a) => ({
      runId: "r",
      runDir: s.runDir,
      config: s.config,
      dryRun: true,
      log: () => {},
    });
    expect(stage.hashExtra!(ctx(a))).not.toBe(stage.hashExtra!(ctx(b)));
  });
});
