import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PublishError } from "./errors.js";
import { createFakeYouTube, type FakeOptions } from "./fake-youtube.js";
import { readUploadRecord } from "./record.js";
import { samplePlan } from "./testing.js";
import { uploadVideos, type UploadOptions } from "./upload.js";
import { YouTubeClient } from "./youtube.js";

async function setup(fake: FakeOptions = {}) {
  const runDir = await mkdtemp(join(tmpdir(), "vf-publish-"));
  await mkdir(join(runDir, "out"));
  await writeFile(join(runDir, "out", "landscape.mp4"), Buffer.from("landscape-bytes"));
  await writeFile(join(runDir, "out", "shorts.mp4"), Buffer.from("shorts-bytes"));
  const youtube = createFakeYouTube(fake);
  const client = new YouTubeClient({
    accessToken: "at",
    fetch: youtube.fetch,
    sleep: async () => {},
  });
  const logs: string[] = [];
  const base: UploadOptions = {
    runId: "run-1",
    runDir,
    plan: samplePlan(),
    formats: ["shorts", "landscape"],
    containsSyntheticMedia: false,
    record: null,
    client,
    dryRun: false,
    log: (m) => logs.push(m),
  };
  return { runDir, youtube, base, logs };
}

const insertCalls = (calls: { url: string; method: string }[]) =>
  calls.filter((c) => c.method === "POST" && c.url.includes("uploadType=resumable"));

describe("uploadVideos", () => {
  it("本編 → Shorts の順に非公開で上げ、記録して、状態を確かめる", async () => {
    const t = await setup();
    const results = await uploadVideos(t.base);
    expect(results.map((r) => [r.format, r.action])).toEqual([
      ["landscape", "uploaded"],
      ["shorts", "uploaded"],
    ]);
    const inserts = insertCalls(t.youtube.calls) as unknown as {
      body: { status: Record<string, unknown>; snippet: { description: string } };
    }[];
    expect(inserts).toHaveLength(2);
    for (const call of inserts) {
      expect(call.body.status.privacyStatus).toBe("private");
      expect(call.body.status).not.toHaveProperty("publishAt");
      expect(call.body.status.containsSyntheticMedia).toBe(false);
    }
    expect(inserts[1]?.body.snippet.description).toContain("watch?v=VIDEO1");
    // 上げた後に状態を取る
    expect(
      t.youtube.calls.filter((c) => c.url.includes("/youtube/v3/videos?part=status")),
    ).toHaveLength(2);
    const record = await readUploadRecord(t.runDir);
    expect(record?.uploads.landscape?.videoId).toBe("VIDEO1");
    expect(record?.uploads.landscape?.verifiedPrivacy).toBe("private");
    expect(record?.uploads.landscape?.sessionUrl).toBeUndefined();
  });

  it("同じ実行の ID で 2 回目を上げない", async () => {
    const t = await setup();
    await uploadVideos(t.base);
    const callsBefore = t.youtube.calls.length;
    const record = await readUploadRecord(t.runDir);
    const second = await uploadVideos({ ...t.base, record });
    expect(second.map((r) => r.action)).toEqual(["skipped", "skipped"]);
    expect(t.youtube.calls.length).toBe(callsBefore);
  });

  it("state の履歴に同じ実行の動画があれば上げない", async () => {
    const t = await setup();
    const results = await uploadVideos({
      ...t.base,
      history: [{ runId: "run-1", videoIds: { landscape: "OLD1", shorts: "OLD2" } }],
    });
    expect(results.map((r) => r.action)).toEqual(["skipped", "skipped"]);
    expect(t.youtube.calls).toHaveLength(0);
  });

  it("重なりの判定の単位を差し替えられる", async () => {
    const t = await setup();
    const results = await uploadVideos({
      ...t.base,
      runId: "run-2",
      // 別の実行 ID でも、同じ題材・同じ形式なら同じ単位にする
      dedupeKey: (_runId, format) => `20261130:github:owner/repo:${format}`,
      history: [{ runId: "run-1", videoIds: { landscape: "OLD1" } }],
      plan: samplePlan(),
    });
    // 履歴の runId は "run-1" で、キーは同じ単位に潰れるので本編は飛ばす
    expect(results.map((r) => [r.format, r.action])).toEqual([
      ["landscape", "skipped"],
      ["shorts", "uploaded"],
    ]);
  });

  it("dry-run は API を呼ばず、送る中身を返し、記録を書かない", async () => {
    const t = await setup();
    const results = await uploadVideos({ ...t.base, dryRun: true, client: undefined });
    expect(t.youtube.calls).toHaveLength(0);
    expect(results.every((r) => r.action === "dry-run")).toBe(true);
    expect(results[0]?.body?.status.privacyStatus).toBe("private");
    expect(await readUploadRecord(t.runDir)).toBeNull();
  });

  it("通信が途切れても、届いた位置から続きを送る", async () => {
    const t = await setup({ dropFirstPutAfter: 5 });
    const results = await uploadVideos({ ...t.base, formats: ["landscape"] });
    expect(results[0]?.action).toBe("uploaded");
    expect(insertCalls(t.youtube.calls)).toHaveLength(1);
    const puts = t.youtube.calls.filter(
      (c) => c.method === "PUT" && c.headers["content-range"]?.includes("-"),
    );
    expect(puts.at(-1)?.headers["content-range"]).toBe("bytes 5-14/15");
  });

  it("記録に再開用の URL があれば、同じセッションで続ける (新しく始めない)", async () => {
    const t = await setup();
    const results = await uploadVideos({
      ...t.base,
      formats: ["landscape"],
      record: {
        schemaVersion: 1,
        runId: "run-1",
        uploads: { landscape: { sessionUrl: "https://upload.example.test/session-1" } },
      },
    });
    expect(results[0]?.action).toBe("uploaded");
    expect(insertCalls(t.youtube.calls)).toHaveLength(0);
  });

  it("再開用のセッションが切れていたら、新しく始める", async () => {
    const t = await setup();
    // 古い URL への問い合わせだけが 404 になる
    const original = t.youtube.fetch;
    let first = true;
    const client = new YouTubeClient({
      accessToken: "at",
      sleep: async () => {},
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).includes("old-session") && first) {
          first = false;
          return new Response(null, { status: 404 });
        }
        return original(input, init);
      }) as typeof fetch,
    });
    const results = await uploadVideos({
      ...t.base,
      client,
      formats: ["landscape"],
      record: {
        schemaVersion: 1,
        runId: "run-1",
        uploads: { landscape: { sessionUrl: "https://upload.example.test/old-session" } },
      },
    });
    expect(results[0]?.action).toBe("uploaded");
    expect(insertCalls(t.youtube.calls)).toHaveLength(1);
  });

  it("上げた動画が private でなければ privacy-mismatch で失敗する (記録は残す)", async () => {
    const t = await setup({ privacyStatus: "public" });
    const error = await uploadVideos({ ...t.base, formats: ["landscape"] }).catch(
      (e: unknown) => e,
    );
    expect((error as PublishError).kind).toBe("privacy-mismatch");
    const record = await readUploadRecord(t.runDir);
    expect(record?.uploads.landscape?.videoId).toBe("VIDEO1");
  });

  it("状態を読む権限がないときは、警告だけで成功にする", async () => {
    const t = await setup({ listStatus: 403 });
    const results = await uploadVideos({ ...t.base, formats: ["landscape"] });
    expect(results[0]?.action).toBe("uploaded");
    expect(t.logs.some((m) => m.includes("警告"))).toBe(true);
    const record = await readUploadRecord(t.runDir);
    expect(record?.uploads.landscape?.verifiedPrivacy).toBeUndefined();
  });

  it("動画のファイルがなければ invalid-input", async () => {
    const t = await setup();
    const error = await uploadVideos({
      ...t.base,
      runDir: join(t.runDir, "missing"),
      formats: ["landscape"],
    }).catch((e: unknown) => e);
    expect((error as PublishError).kind).toBe("invalid-input");
  });

  it("Shorts が作られなかった日は、本編だけ上げて、理由をログと結果に出す", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "shorts.mp4"));
    const results = await uploadVideos({ ...t.base, shortsNotMadeReason: "収まらない" });
    expect(results.map((r) => [r.format, r.action])).toEqual([
      ["landscape", "uploaded"],
      ["shorts", "not-made"],
    ]);
    expect(results[1]?.reason).toBe("収まらない");
    expect(insertCalls(t.youtube.calls)).toHaveLength(1);
    expect(t.logs.join("\n")).toContain("理由: 収まらない");
  });

  it("本編がない日は、Shorts を作らなかった記録があっても失敗にする", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "landscape.mp4"));
    const error = await uploadVideos({ ...t.base, shortsNotMadeReason: "収まらない" }).catch(
      (e: unknown) => e,
    );
    expect((error as PublishError).kind).toBe("invalid-input");
    expect(insertCalls(t.youtube.calls)).toHaveLength(0);
  });

  it("作らなかった記録がないのに Shorts の動画がなければ失敗にする", async () => {
    const t = await setup();
    await rm(join(t.runDir, "out", "shorts.mp4"));
    const error = await uploadVideos(t.base).catch((e: unknown) => e);
    expect((error as PublishError).kind).toBe("invalid-input");
  });

  it("ログと記録に、アクセストークンを書かない", async () => {
    const t = await setup();
    await uploadVideos(t.base);
    expect(t.logs.join("\n")).not.toContain("Bearer");
    expect(t.logs.join("\n")).not.toContain("upload.example.test");
    expect(await readFile(join(t.runDir, "upload.json"), "utf8")).not.toContain("Bearer");
  });
});
