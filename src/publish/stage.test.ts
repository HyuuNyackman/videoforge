import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { runStages } from "../core/runner.js";
import { main } from "../cli/main.js";
import { createFakeYouTube } from "./fake-youtube.js";
import type { StateData } from "../state/index.js";
import { createRecordStage, historyLoader } from "./record-stage.js";
import { createUploadStage } from "./stage.js";
import { samplePlan } from "./testing.js";

const env = {
  YOUTUBE_CLIENT_ID: "id",
  YOUTUBE_CLIENT_SECRET: "secret",
  YOUTUBE_REFRESH_TOKEN: "refresh-secret-value",
};

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "vf-stage-"));
  const runDir = join(dir, "runs", "r1");
  await mkdir(join(runDir, "out"), { recursive: true });
  await writeFile(join(runDir, "out", "landscape.mp4"), "l");
  await writeFile(join(runDir, "out", "shorts.mp4"), "s");
  await writeFile(join(runDir, "publish.json"), JSON.stringify(samplePlan()));
  const config = join(dir, "config.json");
  await writeFile(config, JSON.stringify({ sources: ["hn"], runsDir: join(dir, "runs") }));
  return { dir, runDir, config };
}

function tokenThenYouTube(youtube: ReturnType<typeof createFakeYouTube>, tokenStatus = 200) {
  const tokenCalls: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      tokenCalls.push(String(init?.body));
      return tokenStatus === 200
        ? new Response(JSON.stringify({ access_token: "at" }), { status: 200 })
        : new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    }
    return youtube.fetch(input, init);
  }) as typeof fetch;
  return { fetchFn, tokenCalls };
}

describe("upload の段階", () => {
  it("dry-run は、トークンも API も使わず、upload.json を空で置く", async () => {
    const t = await setup();
    const logs: string[] = [];
    const stage = createUploadStage({
      env: {},
      fetch: (() => {
        throw new Error("呼ばれてはいけない");
      }) as never,
    });
    await runStages({
      stages: [stage],
      ctx: {
        runId: "r1",
        runDir: t.runDir,
        config: parseConfig({ sources: ["hn"] }),
        dryRun: true,
        log: (m) => logs.push(m),
      },
    });
    expect(logs.join("\n")).toContain('"privacyStatus": "private"');
    const record = JSON.parse(await readFile(join(t.runDir, "upload.json"), "utf8"));
    expect(record.uploads).toEqual({});
  });

  it("本番の実行は 2 回動かしても、上げるのは 1 回", async () => {
    const t = await setup();
    const youtube = createFakeYouTube();
    const { fetchFn } = tokenThenYouTube(youtube);
    const run = () =>
      runStages({
        stages: [createUploadStage({ env, fetch: fetchFn })],
        from: "upload",
        ctx: {
          runId: "r1",
          runDir: t.runDir,
          config: parseConfig({ sources: ["hn"] }),
          dryRun: false,
          log: () => {},
        },
      });
    await run();
    const inserts = () =>
      youtube.calls.filter((c) => c.url.includes("uploadType=resumable")).length;
    expect(inserts()).toBe(2);
    await run(); // --from で作り直しても、記録があるので上げ直さない
    expect(inserts()).toBe(2);
  });
});

function memoryStore() {
  const data: StateData = { history: [], snapshots: [] };
  return {
    data,
    read: async () => structuredClone(data),
    update: async (mutate: (d: StateData) => void) => mutate(data),
  };
}

describe("アップ済みの先行記録", () => {
  const runWith = async (
    runDir: string,
    store: ReturnType<typeof memoryStore>,
    fetchFn: typeof fetch,
    options: { formats?: string[]; dryRun?: boolean; withRecord?: boolean } = {},
  ) => {
    const stages = [
      createUploadStage({
        env,
        fetch: fetchFn,
        store,
        loadHistory: historyLoader(store) as never,
        now: () => new Date("2026-12-01T10:00:00Z"),
      }),
      ...(options.withRecord ? [createRecordStage({ store })] : []),
    ];
    await runStages({
      stages,
      ctx: {
        runId: "r1",
        runDir,
        config: parseConfig({
          sources: ["hn"],
          formats: options.formats ?? ["landscape", "shorts"],
        }),
        dryRun: options.dryRun ?? false,
        log: () => {},
      },
    });
  };
  const inserts = (y: ReturnType<typeof createFakeYouTube>) =>
    y.calls.filter((c) => c.url.includes("uploadType=resumable")).length;

  it("upload の後・record の前で落ちても、次の実行 (upload.json なし) は上げ直さない", async () => {
    const store = memoryStore();
    const youtube = createFakeYouTube();
    const { fetchFn } = tokenThenYouTube(youtube);
    await runWith((await setup()).runDir, store, fetchFn);
    expect(inserts(youtube)).toBe(2);
    expect(store.data.history[0]).toMatchObject({ status: "uploaded", runId: "r1" });
    // 新しい実行: upload.json も run ディレクトリもない。record は履歴の ID で published にする
    const next = await setup();
    await runWith(next.runDir, store, fetchFn, { withRecord: true });
    expect(inserts(youtube)).toBe(2);
    expect(store.data.history).toHaveLength(1);
    expect(store.data.history[0]?.status).toBe("published");
    expect(Object.keys(store.data.history[0]?.videoIds ?? {}).sort()).toEqual([
      "landscape",
      "shorts",
    ]);
  });

  it("本編だけ上がって Shorts の前で落ちたら、次の実行は Shorts だけ上げる", async () => {
    const store = memoryStore();
    const youtube = createFakeYouTube();
    const { fetchFn } = tokenThenYouTube(youtube);
    await runWith((await setup()).runDir, store, fetchFn, { formats: ["landscape"] });
    expect(inserts(youtube)).toBe(1);
    const landscapeId = store.data.history[0]?.videoIds?.landscape;
    expect(landscapeId).toBeTruthy();
    await runWith((await setup()).runDir, store, fetchFn, { withRecord: true });
    expect(inserts(youtube)).toBe(2);
    expect(store.data.history[0]?.videoIds?.landscape).toBe(landscapeId);
    expect(store.data.history[0]?.videoIds?.shorts).toBeTruthy();
    expect(store.data.history[0]?.status).toBe("published");
  });

  it("record を 2 回動かしても結果が同じ", async () => {
    const store = memoryStore();
    const { fetchFn } = tokenThenYouTube(createFakeYouTube());
    const t = await setup();
    await runWith(t.runDir, store, fetchFn, { withRecord: true });
    const first = structuredClone(store.data.history);
    await runStages({
      stages: [createRecordStage({ store })],
      from: "record",
      ctx: {
        runId: "r1",
        runDir: t.runDir,
        config: parseConfig({ sources: ["hn"] }),
        dryRun: false,
        log: () => {},
      },
    });
    expect(store.data.history).toEqual(first);
  });

  it("dry-run では state に書かない", async () => {
    const store = memoryStore();
    await runWith(
      (await setup()).runDir,
      store,
      (() => {
        throw new Error("呼ばれてはいけない");
      }) as never,
      { dryRun: true, withRecord: true },
    );
    expect(store.data.history).toEqual([]);
  });
});

describe("upload の段階: Shorts を作らなかった日", () => {
  const skipped = {
    schemaVersion: 1,
    status: "skipped",
    reason: "Shorts が長すぎます",
  };
  const run = (
    t: Awaited<ReturnType<typeof setup>>,
    youtube: ReturnType<typeof createFakeYouTube>,
  ) =>
    runStages({
      stages: [createUploadStage({ env, fetch: tokenThenYouTube(youtube).fetchFn })],
      from: "upload",
      ctx: {
        runId: "r1",
        runDir: t.runDir,
        config: parseConfig({ sources: ["hn"] }),
        dryRun: false,
        log: () => {},
      },
    });

  it("本編だけ上げ、理由を upload.json に残す", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "shorts.mp4"));
    await writeFile(join(t.runDir, "shorts-status.json"), JSON.stringify(skipped));
    const youtube = createFakeYouTube();
    await run(t, youtube);
    expect(youtube.calls.filter((c) => c.url.includes("uploadType=resumable"))).toHaveLength(1);
    const record = JSON.parse(await readFile(join(t.runDir, "upload.json"), "utf8"));
    expect(record.uploads.landscape.videoId).toBeTruthy();
    expect(record.uploads.shorts).toEqual({ skippedReason: "Shorts が長すぎます" });
  });

  it("本編がなければ失敗する", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "landscape.mp4"));
    await rm(join(t.runDir, "out", "shorts.mp4"));
    await writeFile(join(t.runDir, "shorts-status.json"), JSON.stringify(skipped));
    await expect(run(t, createFakeYouTube())).rejects.toThrow();
  });

  it("記録がないのに Shorts の動画がなければ失敗する", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "shorts.mp4"));
    await expect(run(t, createFakeYouTube())).rejects.toThrow();
  });

  it("両方ある日は、今までどおり両方上げる", async () => {
    const t = await setup();
    await writeFile(
      join(t.runDir, "shorts-status.json"),
      JSON.stringify({ schemaVersion: 1, status: "made" }),
    );
    const youtube = createFakeYouTube();
    await run(t, youtube);
    expect(youtube.calls.filter((c) => c.url.includes("uploadType=resumable"))).toHaveLength(2);
  });
});

describe("vf publish", () => {
  it("invalid_grant は、取り直しが要る旨を通知の文にして失敗する", async () => {
    const t = await setup();
    const { fetchFn } = tokenThenYouTube(createFakeYouTube(), 400);
    const lines: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = fetchFn;
    try {
      const code = await main(["publish", "--run-id", "r1", "--config", t.config], {
        env,
        log: (m) => lines.push(m),
      });
      expect(code).toBe(1);
    } finally {
      globalThis.fetch = original;
    }
    const output = lines.join("\n");
    expect(output).toContain("[reauth-required]");
    expect(output).toContain("取り直し");
    expect(output).not.toContain("refresh-secret-value");
  });

  it("--dry-run では YouTube の環境変数がなくても動く", async () => {
    const t = await setup();
    const lines: string[] = [];
    const code = await main(["publish", "--run-id", "r1", "--dry-run", "--config", t.config], {
      env: {},
      log: (m) => lines.push(m),
    });
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("upload=ran");
  });
});
