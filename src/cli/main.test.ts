import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StageDefinition } from "../core/runner.js";
import { STAGE_NAMES } from "../core/types.js";
import { buildRunId } from "../core/run-id.js";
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
    expect(t.ran).toEqual(["collect", "select", "script", "synth", "render", "plan"]);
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
    const render = async (a: { outDir: string }) => void got.push(a.outDir);
    expect(await main(["render", "--input", dir, "--out", "out"], { ...t.env, render })).toBe(0);
    expect(got).toEqual(["out"]);
    expect(await main(["render", "--input", dir], { ...t.env, render })).toBe(2);
    expect(await main(["render", "--input", join(dir, "x"), "--out", "o"], t.env)).toBe(1);
  });
});

describe("main の実行の ID", () => {
  const NOW = new Date("2026-11-30T19:17:00Z"); // 日本時間 2026-12-01 04:17

  /** select が topic.json を書く、差し替えの段階 */
  async function setupWithTopic(topicKey: string) {
    const t = await setup();
    const seenRunIds: string[] = [];
    const stages: StageDefinition[] = STAGE_NAMES.map((name) => ({
      name,
      inputs: [],
      outputs: name === "select" ? ["topic.json"] : [],
      run: async (ctx) => {
        t.ran.push(name);
        seenRunIds.push(`${name}:${ctx.runId}`);
        if (name === "select") {
          await writeFile(
            join(ctx.runDir, "topic.json"),
            JSON.stringify({
              key: topicKey,
              kind: "repo",
              sourceId: "github-search",
              title: "t",
              url: "https://github.com/a/b",
              excerpt: "e",
              selectedAt: NOW.toISOString(),
            }),
          );
        }
      },
    }));
    return { ...t, seenRunIds, env: { ...t.env, stages, now: () => NOW } };
  }

  it("--run-id なしの generate は、日付 + 題材から決めた ID の場所で動く", async () => {
    const t = await setupWithTopic("github:a/b");
    expect(await main(["generate", "--config", t.config], t.env)).toBe(0);
    const runId = buildRunId(NOW, "github:a/b");
    expect(t.seenRunIds).toEqual([
      "collect:20261201",
      "select:20261201",
      `script:${runId}`,
      `synth:${runId}`,
      `render:${runId}`,
      `plan:${runId}`,
    ]);
    const manifest = JSON.parse(
      await readFile(join(t.dir, "runs", runId, "manifest.json"), "utf8"),
    );
    expect(manifest.runId).toBe(runId);
    expect(t.lines).toContain(`runId: ${runId}`);
  });

  it("同じ日・同じ題材でやり直すと、同じ ID の実行を使い、違う題材では別の実行になる", async () => {
    const t = await setupWithTopic("github:a/b");
    await main(["generate", "--config", t.config], t.env);
    await main(["generate", "--config", t.config], t.env);
    expect(t.lines.filter((l) => l.startsWith("runId: ")).slice(-1)).toEqual([
      `runId: ${buildRunId(NOW, "github:a/b")}`,
    ]);
    expect(t.lines.join("\n")).toContain("同じ日に同じ題材の実行があるので");
    const other = await setupWithTopic("github:a/c");
    await main(["generate", "--config", other.config], other.env);
    expect(other.lines).toContain(`runId: ${buildRunId(NOW, "github:a/c")}`);
    expect(buildRunId(NOW, "github:a/b")).not.toBe(buildRunId(NOW, "github:a/c"));
  });

  it("--run-id なしで select より後ろから作り直すのはエラー", async () => {
    const t = await setupWithTopic("github:a/b");
    expect(await main(["generate", "--config", t.config, "--from", "synth"], t.env)).toBe(1);
    expect(t.lines.join("\n")).toContain("--run-id");
  });
});

describe("main の VF_FORMATS", () => {
  async function formatsSeen(vfFormats: string | undefined) {
    const t = await setup();
    const seen: string[][] = [];
    const stages: StageDefinition[] = STAGE_NAMES.map((name) => ({
      name,
      inputs: [],
      outputs: [],
      run: async (ctx) => void seen.push([...ctx.config.formats]),
    }));
    const code = await main(
      ["generate", "--config", t.config, "--run-id", "r1", "--to", "collect"],
      {
        ...t.env,
        stages,
        env: vfFormats === undefined ? {} : { VF_FORMATS: vfFormats },
      },
    );
    return { code, seen, lines: t.lines };
  }

  it("設定の形式を上書きする", async () => {
    expect((await formatsSeen("landscape")).seen).toEqual([["landscape"]]);
    expect((await formatsSeen("shorts,landscape")).seen).toEqual([["shorts", "landscape"]]);
  });

  it("未設定・空なら設定のまま (横と Shorts)", async () => {
    expect((await formatsSeen(undefined)).seen).toEqual([["landscape", "shorts"]]);
    expect((await formatsSeen("")).seen).toEqual([["landscape", "shorts"]]);
  });

  it("不正な値はエラーで、何も動かさない", async () => {
    const r = await formatsSeen("landscape,tiktok");
    expect(r.code).toBe(1);
    expect(r.seen).toEqual([]);
    expect(r.lines.join("\n")).toContain("VF_FORMATS");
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
