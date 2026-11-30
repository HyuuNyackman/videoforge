import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseConfig, type Candidate, type StageContext } from "../core/index.js";
import type { Source } from "../sources/index.js";
import type { StateData } from "../state/index.js";
import { createCollectStage, createSelectStage, type SelectDeps } from "./stages.js";

const NOW = new Date("2026-06-30T03:00:00Z");

function cand(name: string, gain: number): Candidate {
  return {
    key: `github:o/${name}`,
    kind: "repo",
    sourceId: "github-search",
    title: `o/${name}`,
    url: `https://github.com/o/${name}`,
    starsGain: gain,
  };
}

function source(id: string, result: Candidate[] | Error): Source {
  return {
    id,
    fetchCandidates: async () => {
      if (result instanceof Error) throw result;
      return result;
    },
    fetchDetail: async (c) => ({ excerpt: `本文 ${c.title}` }),
  };
}

async function setup(dryRun = false) {
  const runDir = await mkdtemp(join(tmpdir(), "vf-select-"));
  const lines: string[] = [];
  const ctx: StageContext = {
    runId: "r1",
    runDir,
    config: parseConfig({ sources: ["hn"] }),
    dryRun,
    log: (m) => lines.push(m),
  };
  return { ctx, runDir, lines };
}

function deps(sources: Source[], extra: Partial<SelectDeps> = {}): SelectDeps {
  return {
    sources: () => sources,
    loadExclude: async () => ({ keywords: [], owners: [], domains: [] }),
    now: () => NOW,
    ...extra,
  };
}

describe("collect", () => {
  it("1 つのソースが失敗しても、ほかの候補で続ける (警告を残す)", async () => {
    const t = await setup();
    const stage = createCollectStage(
      deps([source("rss", new Error("HTTP 500")), source("hn", [cand("a", 1)])]),
    );
    await stage.run(t.ctx);
    const saved = JSON.parse(await readFile(join(t.runDir, "candidates.json"), "utf8"));
    expect(saved).toHaveLength(1);
    expect(t.lines.join("\n")).toContain("ソース rss が失敗しました: HTTP 500");
  });

  it("すべて失敗したらエラー", async () => {
    const t = await setup();
    const stage = createCollectStage(deps([source("rss", new Error("x"))]));
    await expect(stage.run(t.ctx)).rejects.toThrow("候補をひとつも集められませんでした");
  });
});

describe("select", () => {
  async function collected(t: Awaited<ReturnType<typeof setup>>, cands: Candidate[]) {
    await createCollectStage(deps([source("github-search", cands)])).run(t.ctx);
  }

  it("1 つのソースが失敗しても、ほかの候補で題材を選べる", async () => {
    const t = await setup();
    const sources = [source("rss", new Error("down")), source("github-search", [cand("a", 5)])];
    await createCollectStage(deps(sources)).run(t.ctx);
    await createSelectStage(deps(sources, { update: async () => {} })).run(t.ctx);
    const topic = JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8"));
    expect(topic).toMatchObject({ key: "github:o/a", excerpt: "本文 o/a" });
  });

  it("選んだ題材を selected として記録する", async () => {
    const t = await setup();
    await collected(t, [cand("a", 5)]);
    const data: StateData = { history: [], snapshots: [] };
    const update = vi.fn(async (mutate: (d: StateData) => void) => mutate(data));
    await createSelectStage(deps([source("github-search", [])], { update })).run(t.ctx);
    expect(data.history).toEqual([
      { key: "github:o/a", status: "selected", date: "2026-06-30", runId: "r1" },
    ]);
  });

  it("dry-run では state に書かないが、topic.json は書く", async () => {
    const t = await setup(true);
    await collected(t, [cand("a", 5)]);
    const update = vi.fn(async () => {});
    await createSelectStage(deps([source("github-search", [])], { update })).run(t.ctx);
    expect(update).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/a");
  });

  it("履歴にある題材は選ばない", async () => {
    const t = await setup();
    await collected(t, [cand("a", 500), cand("b", 1)]);
    const readHistory = async () => [
      { key: "github:o/a", status: "published" as const, date: "2026-06-01", runId: "old" },
    ];
    await createSelectStage(
      deps([source("github-search", [])], { readHistory, update: async () => {} }),
    ).run(t.ctx);
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/b");
  });

  it("dry-run でなく、書き込み先がなければエラー", async () => {
    const t = await setup();
    await collected(t, [cand("a", 5)]);
    await expect(createSelectStage(deps([source("github-search", [])])).run(t.ctx)).rejects.toThrow(
      "記録できません",
    );
  });
});
