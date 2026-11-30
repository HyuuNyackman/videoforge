import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StageDefinition } from "../core/runner.js";
import { STAGE_NAMES } from "../core/types.js";
import { main } from "./main.js";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "vf-cli-"));
  const config = join(dir, "config.json");
  await writeFile(config, JSON.stringify({ sources: ["hn"], runsDir: join(dir, "runs") }));
  const ran: string[] = [];
  const dryRuns: boolean[] = [];
  const stages: StageDefinition[] = STAGE_NAMES.map((name) => ({
    name,
    inputs: [],
    outputs: [],
    run: async (ctx) => {
      ran.push(name);
      dryRuns.push(ctx.dryRun);
    },
  }));
  const lines: string[] = [];
  const env = { stages, log: (m: string) => lines.push(m), env: {} as Record<string, string> };
  return { dir, config, ran, dryRuns, lines, env };
}

describe("main", () => {
  it("generate は collect〜render を動かす", async () => {
    const t = await setup();
    expect(await main(["generate", "--config", t.config, "--run-id", "r1"], t.env)).toBe(0);
    expect(t.ran).toEqual(["collect", "select", "script", "synth", "render"]);
    const manifest = JSON.parse(await readFile(join(t.dir, "runs", "r1", "manifest.json"), "utf8"));
    expect(manifest.runId).toBe("r1");
  });

  it("--from と --to で段階を選ぶ", async () => {
    const t = await setup();
    await main(
      ["generate", "--config", t.config, "--run-id", "r1", "--from", "script", "--to", "synth"],
      t.env,
    );
    expect(t.ran).toEqual(["script", "synth"]);
  });

  it("publish は upload と record だけで、--run-id が要る", async () => {
    const t = await setup();
    expect(await main(["publish", "--config", t.config], t.env)).toBe(1);
    expect(await main(["publish", "--config", t.config, "--run-id", "r1"], t.env)).toBe(0);
    expect(t.ran).toEqual(["upload", "record"]);
  });

  it("--dry-run と DRY_RUN=true が段階に伝わる", async () => {
    const t = await setup();
    await main(
      ["generate", "--config", t.config, "--run-id", "a", "--to", "collect", "--dry-run"],
      t.env,
    );
    await main(["generate", "--config", t.config, "--run-id", "b", "--to", "collect"], {
      ...t.env,
      env: { DRY_RUN: "true" },
    });
    await main(["generate", "--config", t.config, "--run-id", "c", "--to", "collect"], t.env);
    expect(t.dryRuns).toEqual([true, true, false]);
  });

  it("グループの外の段階・知らない段階・不正な run-id はエラー", async () => {
    const t = await setup();
    expect(await main(["generate", "--config", t.config, "--to", "upload"], t.env)).toBe(1);
    expect(await main(["generate", "--config", t.config, "--from", "nope"], t.env)).toBe(1);
    expect(await main(["generate", "--config", t.config, "--run-id", "../x"], t.env)).toBe(1);
    expect(t.ran).toEqual([]);
  });

  it("設定が壊れていたらエラーで止まる", async () => {
    const t = await setup();
    await writeFile(t.config, JSON.stringify({ sources: [] }));
    expect(await main(["generate", "--config", t.config, "--run-id", "r1"], t.env)).toBe(1);
    expect(t.lines.join("\n")).toContain("sources");
    expect(t.ran).toEqual([]);
  });

  it("コマンドがないと使い方を出す", async () => {
    const t = await setup();
    expect(await main([], t.env)).toBe(2);
    expect(await main(["render"], t.env)).toBe(2);
  });

  it("render は --input と --out を描画に渡し、足りないと使い方を出す", async () => {
    const t = await setup();
    const dir = await mkdtemp(join(tmpdir(), "vf-render-cli-"));
    const json = {
      schemaVersion: 1,
      theme: "dark",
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
    await writeFile(join(dir, "render-input.json"), JSON.stringify(json));
    await mkdir(join(dir, "audio"));
    await writeFile(join(dir, "audio", "l1.wav"), "");
    const got: string[] = [];
    const render = async (a: { outPath: string }) => void got.push(a.outPath);
    expect(await main(["render", "--input", dir, "--out", "o.mp4"], { ...t.env, render })).toBe(0);
    expect(got).toEqual(["o.mp4"]);
    expect(await main(["render", "--input", dir], { ...t.env, render })).toBe(2);
    expect(await main(["render", "--input", join(dir, "x"), "--out", "o"], t.env)).toBe(1);
  });
});

describe("main dict suggest", () => {
  it("報告から下書きを出す", async () => {
    const { dir, config, lines, env } = await setup();
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(dir, "runs", "r1"), { recursive: true });
    await writeFile(
      join(dir, "runs", "r1", "pronunciation-report.json"),
      JSON.stringify({ proposals: [{ surface: "Hono", reading: "ホノ" }], unregistered: [] }),
    );
    const code = await main(["dict", "suggest", "--run-id", "r1", "--config", config], env);
    expect(code).toBe(0);
    expect(JSON.parse(lines.join("\n")).entries[0]).toMatchObject({
      surface: "Hono",
      reading: "ホノ",
    });
  });

  it("--run-id がないとエラー、不明なサブコマンドは使い方", async () => {
    const { config, lines, env } = await setup();
    expect(await main(["dict", "suggest", "--config", config], env)).toBe(1);
    expect(await main(["dict", "nope"], env)).toBe(2);
    expect(lines.join("\n")).toContain("--run-id");
  });
});
