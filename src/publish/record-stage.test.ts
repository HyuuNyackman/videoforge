import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { runStages } from "../core/runner.js";
import type { StateData } from "../state/index.js";
import {
  PUBLIC_UPLOAD_FILE,
  createRecordStage,
  historyLoader,
  writePublicUploadRecord,
} from "./record-stage.js";
import { samplePlan } from "./testing.js";

const NOW = new Date("2026-12-01T09:47:00Z");

function memoryStore(initial: StateData["history"] = []) {
  const data: StateData = { history: [...initial], snapshots: [] };
  return {
    data,
    read: async () => structuredClone(data),
    update: async (mutate: (d: StateData) => void) => mutate(data),
  };
}

async function setup(uploads: Record<string, unknown> | null) {
  const runDir = join(await mkdtemp(join(tmpdir(), "vf-record-")), "r1");
  await mkdir(runDir, { recursive: true });
  await writeFile(join(runDir, "publish.json"), JSON.stringify(samplePlan()));
  if (uploads !== null) {
    await writeFile(
      join(runDir, "upload.json"),
      JSON.stringify({ schemaVersion: 1, runId: "r1", uploads }),
    );
  }
  return runDir;
}

function run(runDir: string, store: ReturnType<typeof memoryStore> | undefined, dryRun = false) {
  return runStages({
    stages: [createRecordStage({ store, now: () => NOW })],
    ctx: { runId: "r1", runDir, config: parseConfig({ sources: ["hn"] }), dryRun, log: () => {} },
  });
}

describe("record の段階", () => {
  it("投稿の後に、state に published と動画の ID を書く", async () => {
    const runDir = await setup({
      landscape: { videoId: "L1", sessionUrl: "https://upload.example.test/s" },
      shorts: { videoId: "S1" },
    });
    const store = memoryStore([
      { key: "github:owner/repo", status: "selected", date: "2026-12-01", runId: "r1" },
    ]);
    await run(runDir, store);
    expect(store.data.history).toEqual([
      {
        key: "github:owner/repo",
        status: "published",
        date: "2026-12-01",
        runId: "r1",
        videoIds: { landscape: "L1", shorts: "S1" },
      },
    ]);
  });

  it("dry-run では state に書かない", async () => {
    const store = memoryStore();
    await run(await setup({}), store, true);
    expect(store.data.history).toEqual([]);
  });

  it("動画の ID がなければ失敗する (履歴に記録済みなら何もしない)", async () => {
    await expect(run(await setup({}), memoryStore())).rejects.toThrow("動画の ID がありません");
    const store = memoryStore([
      { key: "github:owner/repo", status: "published", date: "2026-12-01", runId: "r1" },
    ]);
    await run(await setup({}), store);
    expect(store.data.history).toHaveLength(1);
  });

  it("state の置き場所がなければ失敗する", async () => {
    await expect(run(await setup({ landscape: { videoId: "L1" } }), undefined)).rejects.toThrow(
      "state に書き込めない",
    );
  });
});

describe("historyLoader", () => {
  it("published だけを、投稿の二重の防止が読む形で返す", async () => {
    const store = memoryStore([
      { key: "a", status: "selected", date: "2026-12-01", runId: "r0" },
      {
        key: "b",
        status: "published",
        date: "2026-12-01",
        runId: "r1",
        videoIds: { landscape: "L" },
      },
    ]);
    expect(await historyLoader(store)?.()).toEqual([{ runId: "r1", videoIds: { landscape: "L" } }]);
    expect(historyLoader(undefined)).toBeUndefined();
  });
});

describe("artifact 用の投稿の記録", () => {
  it("再開用のアップロードの URL を外して書く", async () => {
    const runDir = await setup({
      landscape: { sessionUrl: "https://upload.example.test/secret-session" },
      shorts: { videoId: "S1" },
    });
    expect(await writePublicUploadRecord(runDir)).toBe(true);
    const text = await readFile(join(runDir, PUBLIC_UPLOAD_FILE), "utf8");
    expect(text).not.toContain("secret-session");
    expect(text).not.toContain("sessionUrl");
    expect(JSON.parse(text).uploads.shorts.videoId).toBe("S1");
    expect(await writePublicUploadRecord(await setup(null))).toBe(false);
  });
});
