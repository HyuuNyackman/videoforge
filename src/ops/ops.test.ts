import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../cli/main.js";
import { buildRunId } from "../core/run-id.js";
import { createGitHubApi, type GitHubApi, type RunArtifact } from "./github.js";
import { findGeneration } from "./handoff.js";
import { buildNotification, notifyWebhook } from "./notify.js";
import { buildRunSummary } from "./summary.js";

// 日本時間 2026-12-01 18:47
const NOW = new Date("2026-12-01T09:47:00Z");
const TODAY_ID = buildRunId(new Date("2026-11-30T19:17:00Z"), "github:a/b");
const YESTERDAY_ID = buildRunId(new Date("2026-11-29T19:17:00Z"), "github:a/z");

interface FakeRun {
  id: number;
  created_at: string;
  artifacts: RunArtifact[];
}

function fakeApi(runs: FakeRun[]) {
  const api: GitHubApi = {
    listSuccessfulRuns: async () =>
      runs.map((r) => ({
        id: r.id,
        status: "completed",
        conclusion: "success",
        created_at: r.created_at,
        html_url: `https://example.test/runs/${r.id}`,
      })),
    listRunArtifacts: async (id) => runs.find((r) => r.id === id)?.artifacts ?? [],
  };
  return { api };
}

const artifact = (runId: string, expired = false): RunArtifact => ({
  id: 1,
  name: `video-${runId}`,
  expired,
});

describe("findGeneration (生成の結果の受け渡し)", () => {
  it("今日 (日本時間) の成功した生成を選び、前の日のものは選ばない", async () => {
    const { api } = fakeApi([
      { id: 1, created_at: "2026-11-29T19:17:00Z", artifacts: [artifact(YESTERDAY_ID)] },
      { id: 2, created_at: "2026-11-30T19:17:30Z", artifacts: [artifact(TODAY_ID)] },
    ]);
    const result = await findGeneration({ api, workflow: "generate.yml", now: NOW });
    expect(result).toMatchObject({
      found: true,
      workflowRunId: 2,
      artifactName: `video-${TODAY_ID}`,
      runId: TODAY_ID,
    });
  });

  it("今日が複数あれば、新しいほうを選ぶ", async () => {
    const newer = buildRunId(NOW, "github:a/new");
    const { api } = fakeApi([
      { id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [artifact(TODAY_ID)] },
      { id: 3, created_at: "2026-12-01T01:00:00Z", artifacts: [artifact(newer)] },
    ]);
    const result = await findGeneration({ api, workflow: "generate.yml", now: NOW });
    expect(result).toMatchObject({ found: true, workflowRunId: 3, runId: newer });
  });

  it("今日の成功がない、または artifact の期限が切れていれば見つからない", async () => {
    const old = fakeApi([
      { id: 1, created_at: "2026-11-29T19:17:00Z", artifacts: [artifact(YESTERDAY_ID)] },
    ]);
    expect(await findGeneration({ api: old.api, workflow: "g.yml", now: NOW })).toMatchObject({
      found: false,
    });
    const expired = fakeApi([
      { id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [artifact(TODAY_ID, true)] },
    ]);
    expect(await findGeneration({ api: expired.api, workflow: "g.yml", now: NOW })).toMatchObject({
      found: false,
    });
    expect(await findGeneration({ api: fakeApi([]).api, workflow: "g.yml", now: NOW })).toEqual({
      found: false,
      reason: expect.stringContaining("今日"),
    });
  });

  it("手動で実行の ID を指定すると、日付に関わらずその artifact を探す", async () => {
    const { api } = fakeApi([
      { id: 1, created_at: "2026-11-29T19:17:00Z", artifacts: [artifact(YESTERDAY_ID)] },
      { id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [artifact(TODAY_ID)] },
    ]);
    expect(
      await findGeneration({ api, workflow: "g.yml", now: NOW, runId: YESTERDAY_ID }),
    ).toMatchObject({ found: true, workflowRunId: 1, runId: YESTERDAY_ID });
    expect(
      await findGeneration({ api, workflow: "g.yml", now: NOW, runId: "20260101-deadbeef" }),
    ).toMatchObject({ found: false });
  });
});

describe("findGeneration (dry-run の artifact)", () => {
  const dry = { id: 1, name: `dryrun-${TODAY_ID}`, expired: false };

  it("日付で自動に探すときは取らない", async () => {
    const { api } = fakeApi([{ id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [dry] }]);
    expect(await findGeneration({ api, workflow: "g.yml", now: NOW })).toMatchObject({
      found: false,
    });
  });

  it("実行の ID を指定した手動の確認では探す", async () => {
    const { api } = fakeApi([{ id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [dry] }]);
    expect(
      await findGeneration({ api, workflow: "g.yml", now: NOW, runId: TODAY_ID }),
    ).toMatchObject({ found: true, artifactName: `dryrun-${TODAY_ID}`, runId: TODAY_ID });
  });
});

describe("vf handoff", () => {
  it("見つかれば 0、なければ 3 を返し、ステップの出力に書く", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-handoff-"));
    const outFile = join(dir, "out");
    const lines: string[] = [];
    const ok = fakeApi([
      { id: 2, created_at: "2026-11-30T19:17:00Z", artifacts: [artifact(TODAY_ID)] },
    ]);
    const env = { GITHUB_OUTPUT: outFile };
    const common = { now: () => NOW, log: (m: string) => lines.push(m), env };
    expect(
      await main(["handoff", "--workflow", "generate.yml"], { ...common, github: ok.api }),
    ).toBe(0);
    expect(await readFile(outFile, "utf8")).toContain(`run_id=${TODAY_ID}`);

    const none = fakeApi([]);
    const outFile2 = join(dir, "out2");
    expect(
      await main(["handoff", "--workflow", "generate.yml"], {
        ...common,
        env: { GITHUB_OUTPUT: outFile2 },
        github: none.api,
      }),
    ).toBe(3);
    expect(await readFile(outFile2, "utf8")).toBe("found=false\n");
  });
});

describe("通知", () => {
  const input = {
    kind: "publish-failed" as const,
    workflow: "publish",
    date: "2026-12-01",
    runId: "20261201-abc",
    stage: "publish",
    errorKind: "invalid_grant",
    runUrl: "https://example.test/runs/9",
  };
  const config = { url: "https://hooks.example.test/exec", token: "tok-secret" };

  function fakeFetch(status = 200) {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response('{"ok":true}', { status });
    }) as typeof fetch;
    return { calls, fetchFn };
  }

  it("本文に workflow・日付・runId・段階・失敗の種類・実行の URL が入る", () => {
    const payload = buildNotification(input);
    expect(payload.subject).toBe("publish の失敗 (2026-12-01)");
    for (const text of [
      "publish",
      "2026-12-01",
      "20261201-abc",
      "失敗した段階: publish",
      "失敗の種類: invalid_grant",
      "https://example.test/runs/9",
      "取り直し",
      "手動で投稿する",
    ]) {
      expect(payload.message).toContain(text);
    }
    expect(payload.runId).toBe("20261201-abc");
  });

  it("秘密は入らない: 認証情報の入った URL は伏せ、自由な文の失敗の種類は捨てる", () => {
    const payload = buildNotification({
      ...input,
      errorKind: "invalid_grant: token=abc123 secret",
      runUrl: "https://user:secret-token@example.test/x",
    });
    const text = JSON.stringify(payload);
    expect(text).not.toContain("secret-token");
    expect(text).not.toContain("abc123");
    expect(payload.errorKind).toBeUndefined();
  });

  it("Webhook に JSON を POST し、合言葉は token として送るが本文には出さない", async () => {
    const { calls, fetchFn } = fakeFetch();
    const result = await notifyWebhook(config, input, fetchFn);
    expect(result).toEqual({ action: "sent" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(config.url);
    expect(calls[0]?.body.token).toBe("tok-secret");
    expect(String(calls[0]?.body.message)).not.toContain("tok-secret");
  });

  it("Webhook がエラーを返したら、本文を出さずに例外にする", async () => {
    const { fetchFn } = fakeFetch(500);
    const error = await notifyWebhook(config, input, fetchFn).catch((e: Error) => e);
    expect((error as Error).message).toContain("500");
    expect((error as Error).message).not.toContain("tok-secret");
  });

  it("URL か合言葉がなければ、送らずに警告だけ出す", async () => {
    const { calls, fetchFn } = fakeFetch();
    for (const partial of [
      { url: undefined, token: "t" },
      { url: "https://hooks.example.test/exec", token: undefined },
      { url: "", token: "" },
    ]) {
      expect((await notifyWebhook(partial, input, fetchFn)).action).toBe("skipped");
    }
    expect(calls).toHaveLength(0);
  });

  it("vf notify は不正な種類と workflow なしをエラーにし、Secrets がなければ警告で 0 を返す", async () => {
    const { calls, fetchFn } = fakeFetch();
    const lines: string[] = [];
    const base = { now: () => NOW, log: (m: string) => lines.push(m), fetch: fetchFn };
    expect(
      await main(["notify", "--kind", "nope", "--workflow", "publish"], { ...base, env: {} }),
    ).toBe(1);
    expect(await main(["notify", "--kind", "no-generation"], { ...base, env: {} })).toBe(1);
    expect(
      await main(["notify", "--kind", "no-generation", "--workflow", "publish"], {
        ...base,
        env: {},
      }),
    ).toBe(0);
    expect(calls).toHaveLength(0);
    expect(lines.join("\n")).toContain("警告");

    const env = { NOTIFY_WEBHOOK_URL: config.url, NOTIFY_TOKEN: config.token };
    expect(
      await main(
        ["notify", "--kind", "generate-failed", "--workflow", "generate", "--run-id", "r1"],
        { ...base, env },
      ),
    ).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body.date).toBe("2026-12-01");
    expect(calls[0]?.body.runId).toBe("r1");
  });
});

describe("GitHub API クライアント", () => {
  it("トークンを Authorization に付け、失敗の文面に本文を載せない", async () => {
    const seen: { url: string; auth: string | undefined }[] = [];
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({
        url: String(url),
        auth: (init?.headers as Record<string, string>).Authorization,
      });
      return new Response("secret body", { status: 403 });
    }) as typeof fetch;
    const api = createGitHubApi({ repository: "o/r", token: "tok", fetch: fetchFn });
    const error = await api.listSuccessfulRuns("generate.yml").catch((e: Error) => e);
    expect((error as Error).message).toContain("403");
    expect((error as Error).message).not.toContain("secret body");
    expect(seen[0]).toEqual({
      url: "https://api.github.com/repos/o/r/actions/workflows/generate.yml/runs?status=success&per_page=30",
      auth: "Bearer tok",
    });
    expect(() => createGitHubApi({ repository: "bad", token: "t" })).toThrow();
  });
});

describe("サマリー", () => {
  it("読みの報告と投稿の結果を Markdown にする (再開用の URL は出さない)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-summary-"));
    const runs = join(dir, "runs");
    const runDir = join(runs, "r1");
    await mkdir(runDir, { recursive: true });
    await writeFile(
      join(runDir, "pronunciation-report.json"),
      JSON.stringify({
        proposals: [{ surface: "Hono", reading: "ホノ" }],
        unregistered: [{ surface: "pnpm", count: 3 }],
        dropped: [],
      }),
    );
    await writeFile(
      join(runDir, "upload.public.json"),
      JSON.stringify({ schemaVersion: 1, runId: "r1", uploads: { landscape: { videoId: "abc" } } }),
    );
    const text = await buildRunSummary(runDir, "r1");
    expect(text).toContain("pnpm");
    expect(text).toContain("ホノ");
    expect(text).toContain("abc");
    expect(await buildRunSummary(join(runs, "none"), "none")).toBe("");

    const config = join(dir, "config.json");
    await writeFile(config, JSON.stringify({ sources: ["hn"], runsDir: runs }));
    const target = join(dir, "summary.md");
    const code = await main(["summary", "--run-id", "r1", "--config", config], {
      env: { GITHUB_STEP_SUMMARY: target },
      log: () => {},
    });
    expect(code).toBe(0);
    expect(await readFile(target, "utf8")).toContain("読みの報告");
  });

  it("Shorts を作らなかった日は、上げなかった理由を出す", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-summary-"));
    const runDir = join(dir, "r1");
    await mkdir(runDir, { recursive: true });
    await writeFile(
      join(runDir, "upload.public.json"),
      JSON.stringify({
        schemaVersion: 1,
        runId: "r1",
        uploads: { landscape: { videoId: "abc" }, shorts: { skippedReason: "収まらない" } },
      }),
    );
    const text = await buildRunSummary(runDir, "r1");
    expect(text).toContain("shorts: 作られなかったので上げていません (理由: 収まらない)");
  });
});
