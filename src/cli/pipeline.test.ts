import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildRunId } from "../core/run-id.js";
import { createFakeYouTube } from "../publish/fake-youtube.js";
import type { RenderFn } from "../render/index.js";
import type { StateData } from "../state/index.js";
import { main } from "./main.js";

// 日本時間 2026-12-01 04:17 に生成し、18:47 に投稿する
const MORNING = new Date("2026-11-30T19:17:00Z");
const EVENING = new Date("2026-12-01T09:47:00Z");

const HN_STORY = {
  id: 1,
  type: "story",
  title: "Hono 5 released",
  url: "https://example.test/hono",
};

/** 外の API の代わり: Hacker News と YouTube。ほかへの通信は失敗させる。 */
function mockInternet(youtube = createFakeYouTube()) {
  const urls: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith("/topstories.json")) return Response.json([1]);
    if (url.endsWith("/item/1.json")) return Response.json(HN_STORY);
    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "access" });
    }
    if (url.includes("googleapis.com")) return youtube.fetch(input, init);
    if (url.includes("upload.example.test")) return youtube.fetch(input, init);
    throw new Error(`想定していない通信です: ${url}`);
  }) as typeof fetch;
  return { fetchFn, urls, youtube };
}

/** 描画の代わり: 出力のファイルだけを置く。 */
const fakeRender: RenderFn = async ({ input, outDir }) => {
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "landscape.mp4"), "landscape");
  if (input.shorts) await writeFile(join(outDir, "shorts.mp4"), "shorts");
  await writeFile(join(outDir, "thumbnail.png"), "png");
};

function memoryStore() {
  const data: StateData = { history: [], snapshots: [] };
  return {
    data,
    read: async () => structuredClone(data),
    update: async (mutate: (d: StateData) => void | Promise<void>) => {
      await mutate(data);
    },
  };
}

async function setup(formats?: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "vf-e2e-"));
  const configDir = join(dir, "config");
  await mkdir(configDir);
  const config = join(configDir, "videoforge.json");
  await writeFile(
    config,
    JSON.stringify({
      sources: ["hn"],
      runsDir: join(dir, "runs"),
      ...(formats ? { formats } : {}),
    }),
  );
  await writeFile(join(configDir, "exclude.json"), JSON.stringify({}));
  await writeFile(join(configDir, "vet.json"), JSON.stringify({}));
  return { dir, config };
}

describe("生成と投稿の通し", () => {
  it("dry-run で、生成 (collect〜plan) から投稿 (upload・record) まで最後まで動く", async () => {
    const t = await setup();
    const net = mockInternet();
    const store = memoryStore();
    const lines: string[] = [];
    const base = { env: {}, log: (m: string) => lines.push(m), fetch: net.fetchFn, store };

    expect(
      await main(["generate", "--dry-run", "--config", t.config], {
        ...base,
        now: () => MORNING,
        render: fakeRender,
      }),
    ).toBe(0);
    const runId = buildRunId(MORNING, "https://example.test/hono");
    const runDir = join(t.dir, "runs", runId);
    expect(lines).toContain(`runId: ${runId}`);
    const files = await readdir(runDir);
    for (const name of ["topic.json", "script.json", "credits.json", "publish.json", "out"]) {
      expect(files).toContain(name);
    }
    const plan = JSON.parse(await readFile(join(runDir, "publish.json"), "utf8"));
    expect(plan.topicKey).toBe("https://example.test/hono");
    expect(plan.credits[0]).toMatch(/^VOICEVOX:/);
    // dry-run なので state には何も書かない
    expect(store.data.history).toEqual([]);

    expect(
      await main(["publish", "--dry-run", "--run-id", runId, "--config", t.config], {
        ...base,
        now: () => EVENING,
      }),
    ).toBe(0);
    expect(lines.join("\n")).toContain("upload=ran record=ran");
    expect(store.data.history).toEqual([]);
    // 外へ出た通信は、題材の取得 (Hacker News) だけ
    expect(net.urls.every((u) => u.includes("hacker-news"))).toBe(true);
  });

  it("本番の形で、生成 → 投稿の後に state に published が書かれ、やり直しても二重に上がらない", async () => {
    const t = await setup();
    const net = mockInternet();
    const store = memoryStore();
    const env = {
      YOUTUBE_CLIENT_ID: "id",
      YOUTUBE_CLIENT_SECRET: "secret",
      YOUTUBE_REFRESH_TOKEN: "refresh",
    };
    const lines: string[] = [];
    const base = { log: (m: string) => lines.push(m), fetch: net.fetchFn, store };

    // 生成は dry-run の固定の入力 (LLM と VOICEVOX を使わない) だが、選んだ記録は本番と同じ形で調べる
    await main(["generate", "--dry-run", "--config", t.config], {
      ...base,
      env: {},
      now: () => MORNING,
      render: fakeRender,
    });
    const runId = buildRunId(MORNING, "https://example.test/hono");

    const publish = () =>
      main(["publish", "--run-id", runId, "--config", t.config], {
        ...base,
        env,
        now: () => EVENING,
        // upload の API は fetch を直接使う
      });
    const original = globalThis.fetch;
    globalThis.fetch = net.fetchFn;
    try {
      expect(await publish()).toBe(0);
      expect(store.data.history).toEqual([
        {
          key: "https://example.test/hono",
          status: "published",
          date: "2026-12-01",
          runId,
          videoIds: { landscape: "VIDEO1", shorts: "VIDEO1" },
        },
      ]);
      const inserts = () =>
        net.youtube.calls.filter((c) => c.url.includes("uploadType=resumable")).length;
      expect(inserts()).toBe(2);

      // upload.json を消しても、state の履歴があれば上げ直さない
      await rm(join(t.dir, "runs", runId, "upload.json"));
      await rm(join(t.dir, "runs", runId, "manifest.json"));
      expect(await publish()).toBe(0);
      expect(inserts()).toBe(2);
      expect(store.data.history).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }

    // artifact に入れる記録には、再開用の URL がない
    const publicRecord = await readFile(join(t.dir, "runs", runId, "upload.public.json"), "utf8");
    expect(publicRecord).not.toContain("sessionUrl");
    expect(publicRecord).toContain("VIDEO1");
  });

  it("VF_FORMATS=landscape なら、Shorts を作らず上げない", async () => {
    const t = await setup();
    const net = mockInternet();
    const base = {
      env: { VF_FORMATS: "landscape" },
      log: () => {},
      fetch: net.fetchFn,
      store: memoryStore(),
    };
    await main(["generate", "--dry-run", "--config", t.config], {
      ...base,
      now: () => MORNING,
      render: fakeRender,
    });
    const runId = buildRunId(MORNING, "https://example.test/hono");
    const out = await readdir(join(t.dir, "runs", runId, "out"));
    expect(out).toContain("landscape.mp4");
    expect(out).not.toContain("shorts.mp4");
  });
});
