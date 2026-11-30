import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";
import { readManifest } from "./manifest.js";
import { RunnerError, runStages, type StageContext, type StageDefinition } from "./runner.js";

let runDir: string;
let calls: string[];

function ctx(overrides: Partial<StageContext> = {}): StageContext {
  return {
    runId: "20261201-ab12",
    runDir,
    config: parseConfig({ sources: ["hn"] }),
    dryRun: false,
    log: () => {},
    ...overrides,
  };
}

/** collect → select → script の 3 段階。select は candidates を読み topic を、script は topic を読み script を書く。 */
function stages(): StageDefinition[] {
  const write =
    (name: StageDefinition["name"], file: string, body: (c: StageContext) => Promise<string>) =>
    async (c: StageContext) => {
      calls.push(name);
      await writeFile(join(c.runDir, file), await body(c));
    };
  return [
    {
      name: "collect",
      inputs: [],
      outputs: ["candidates.json"],
      run: write("collect", "candidates.json", async () => "[]"),
    },
    {
      name: "select",
      inputs: ["candidates.json"],
      outputs: ["topic.json"],
      run: write(
        "select",
        "topic.json",
        async (c) => await readFile(join(c.runDir, "candidates.json"), "utf8"),
      ),
    },
    {
      name: "script",
      inputs: ["topic.json"],
      outputs: ["script.json"],
      run: write(
        "script",
        "script.json",
        async (c) => await readFile(join(c.runDir, "topic.json"), "utf8"),
      ),
    },
  ];
}

beforeEach(async () => {
  runDir = join(await mkdtemp(join(tmpdir(), "vf-run-")), "run");
  await mkdir(runDir, { recursive: true });
  calls = [];
});

describe("runStages", () => {
  it("段階を順に動かし、manifest に記録する", async () => {
    const results = await runStages({ stages: stages(), ctx: ctx() });
    expect(results.map((r) => r.status)).toEqual(["ran", "ran", "ran"]);
    expect(calls).toEqual(["collect", "select", "script"]);

    const manifest = await readManifest(runDir);
    expect(manifest?.runId).toBe("20261201-ab12");
    expect(Object.keys(manifest?.stages ?? {})).toEqual(["collect", "select", "script"]);
    expect(manifest?.stages.select?.outputs).toEqual(["topic.json"]);
    expect(manifest?.stages.select?.dryRun).toBe(false);
  });

  it("入力が同じなら、2 回目は飛ばす", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    calls = [];
    const results = await runStages({ stages: stages(), ctx: ctx() });
    expect(results.map((r) => r.status)).toEqual(["cached", "cached", "cached"]);
    expect(calls).toEqual([]);
  });

  it("入力のハッシュが変わると、その段階から作り直す", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    calls = [];
    await writeFile(join(runDir, "candidates.json"), '[{"changed":true}]');
    const results = await runStages({ stages: stages(), ctx: ctx() });
    // collect の入力はない (同じ) ので飛ばす。candidates を読む select から先は作り直す
    expect(results.map((r) => `${r.stage}=${r.status}`)).toEqual([
      "collect=cached",
      "select=ran",
      "script=ran",
    ]);
    expect(calls).toEqual(["select", "script"]);
  });

  it("出力のファイルが消えていたら作り直す", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    calls = [];
    await writeFile(join(runDir, "script.json"), "");
    const { rm } = await import("node:fs/promises");
    await rm(join(runDir, "script.json"));
    await runStages({ stages: stages(), ctx: ctx() });
    expect(calls).toEqual(["script"]);
  });

  it("hashExtra が変わると作り直す", async () => {
    const withExtra = (extra: string) =>
      stages().map((s) => (s.name === "collect" ? { ...s, hashExtra: () => extra } : s));
    await runStages({ stages: withExtra("a"), ctx: ctx() });
    calls = [];
    await runStages({ stages: withExtra("b"), ctx: ctx() });
    expect(calls).toEqual(["collect"]);
  });

  it("--from で前の段階を飛ばし、そこから作り直す", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    calls = [];
    const results = await runStages({ stages: stages(), ctx: ctx(), from: "select" });
    expect(results.map((r) => r.stage)).toEqual(["select", "script"]);
    // 入力が同じでも、--from の範囲は作り直す
    expect(calls).toEqual(["select", "script"]);
  });

  it("--from の段階の入力がないとエラー", async () => {
    await expect(runStages({ stages: stages(), ctx: ctx(), from: "script" })).rejects.toThrow(
      /入力がありません: topic\.json/,
    );
    expect(calls).toEqual([]);
  });

  it("--to でそこまでで止める", async () => {
    const results = await runStages({ stages: stages(), ctx: ctx(), to: "select" });
    expect(results.map((r) => r.stage)).toEqual(["collect", "select"]);
    expect(calls).toEqual(["collect", "select"]);
  });

  it("--from と --to で範囲を絞る", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    calls = [];
    await runStages({ stages: stages(), ctx: ctx(), from: "select", to: "select" });
    expect(calls).toEqual(["select"]);
  });

  it("--from が --to より後ろ、知らない段階はエラー", async () => {
    await expect(
      runStages({ stages: stages(), ctx: ctx(), from: "script", to: "select" }),
    ).rejects.toThrow(RunnerError);
    await expect(runStages({ stages: stages(), ctx: ctx(), from: "upload" })).rejects.toThrow(
      /--from/,
    );
  });

  it("dry-run の記録は、本番の実行で「終わった」と数えない", async () => {
    await runStages({ stages: stages(), ctx: ctx({ dryRun: true }) });
    expect((await readManifest(runDir))?.stages.collect?.dryRun).toBe(true);
    calls = [];
    await runStages({ stages: stages(), ctx: ctx() });
    expect(calls).toEqual(["collect", "select", "script"]);
    expect((await readManifest(runDir))?.stages.collect?.dryRun).toBe(false);
  });

  it("途中の段階が落ちても、終わった段階の記録は残り、続きから動かせる", async () => {
    const broken = stages().map((s) =>
      s.name === "select"
        ? {
            ...s,
            run: async () => {
              throw new Error("boom");
            },
          }
        : s,
    );
    await expect(runStages({ stages: broken, ctx: ctx() })).rejects.toThrow("boom");
    expect(Object.keys((await readManifest(runDir))?.stages ?? {})).toEqual(["collect"]);
    calls = [];
    await runStages({ stages: stages(), ctx: ctx() });
    expect(calls).toEqual(["select", "script"]);
  });

  it("出力を書かない段階はエラー", async () => {
    const lazy = [{ ...stages()[0]!, run: async () => {} }];
    await expect(runStages({ stages: lazy, ctx: ctx() })).rejects.toThrow(/出力ができていません/);
  });

  it("別の runId の manifest があるとエラー", async () => {
    await runStages({ stages: stages(), ctx: ctx() });
    await expect(runStages({ stages: stages(), ctx: ctx({ runId: "other" }) })).rejects.toThrow(
      /runId/,
    );
  });
});
