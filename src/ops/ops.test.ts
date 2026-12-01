import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../cli/main.js";
import { buildRunId } from "../core/run-id.js";
import { createGitHubApi, type GitHubApi, type RunArtifact } from "./github.js";
import { findGeneration } from "./handoff.js";
import { GMAIL_SEND_ENDPOINT, buildNotification, buildRfc2822, notifyGmail } from "./notify.js";
import { TOKEN_ENDPOINT } from "../publish/oauth.js";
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
  const env = {
    NOTIFY_CLIENT_ID: "cid",
    NOTIFY_CLIENT_SECRET: "csecret-value",
    NOTIFY_REFRESH_TOKEN: "refresh-value",
    NOTIFY_TO: "me@example.test",
  };

  /** トークンのエンドポイントと Gmail API の両方を受けるモック */
  function fakeFetch(options: { sendStatus?: number; tokenStatus?: number } = {}) {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({
        url: u,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body),
      });
      if (u === TOKEN_ENDPOINT) {
        return options.tokenStatus
          ? new Response('{"error":"invalid_grant"}', { status: options.tokenStatus })
          : new Response('{"access_token":"access-value"}');
      }
      return new Response("response-body-secret", { status: options.sendStatus ?? 200 });
    }) as typeof fetch;
    return { calls, fetchFn };
  }

  function decodeRaw(call: { body: string } | undefined): string {
    const raw = (JSON.parse(call?.body ?? "{}") as { raw: string }).raw;
    return Buffer.from(raw, "base64url").toString("utf8");
  }

  it("本文に workflow・日付・runId・段階・失敗の種類・実行の URL が入る", () => {
    const { subject, body } = buildNotification(input);
    expect(subject).toBe("[videoforge] publish の失敗 (2026-12-01)");
    for (const text of [
      "workflow: publish",
      "2026-12-01",
      "20261201-abc",
      "失敗した段階: publish",
      "失敗の種類: invalid_grant",
      "https://example.test/runs/9",
      "取り直し",
      "手動で投稿する",
    ]) {
      expect(body).toContain(text);
    }
  });

  it("無料枠の使い切りは、種類でも失敗の種類でも本文に出る", () => {
    const byKind = buildNotification({ ...input, kind: "quota-exhausted", errorKind: undefined });
    const byError = buildNotification({
      ...input,
      kind: "generate-failed",
      errorKind: "gemini_quota_exhausted",
    });
    for (const { body } of [byKind, byError]) {
      expect(body).toContain("Gemini の無料枠を使い切った。太平洋時間の 0 時 (日本時間の 17 時");
    }
    expect(byKind.body).toContain("動画の生成が止まりました");
    expect(byError.body).toContain("失敗の種類: gemini_quota_exhausted");
  });

  it("秘密は入らない: 認証情報の入った URL は伏せ、自由な文の失敗の種類は捨てる", () => {
    const { subject, body } = buildNotification({
      ...input,
      errorKind: "invalid_grant: token=abc123 secret",
      runUrl: "https://user:secret-token@example.test/x",
    });
    const text = subject + body;
    expect(text).not.toContain("secret-token");
    expect(text).not.toContain("abc123");
    expect(text).not.toContain("失敗の種類");
  });

  it("メールは RFC 2822: 日本語の件名は MIME の encoded-word、本文は base64、宛先に改行は通さない", () => {
    const { subject, body } = buildNotification(input);
    const mail = buildRfc2822({ to: "me@example.test", subject, body });
    expect(mail).toContain("To: me@example.test\r\n");
    expect(mail).toContain("Content-Type: text/plain; charset=UTF-8");
    const subjectHeader = mail.split("\r\n\r\n")[0]?.match(/Subject: ([\s\S]*?)\r\nMIME/)?.[1];
    const words = (subjectHeader ?? "").split("\r\n ");
    expect(words.length).toBeGreaterThan(0);
    for (const word of words) expect(word).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(words.every((w) => w.length <= 75)).toBe(true);
    const decoded = words
      .map((w) => Buffer.from(w.slice(10, -2), "base64").toString("utf8"))
      .join("");
    expect(decoded).toBe(subject);
    expect(mail).not.toContain("失敗しました");
    expect(() => buildRfc2822({ to: "a@b.test\r\nBcc: x@y.test", subject, body })).toThrow();
  });

  it("リフレッシュトークンからアクセストークンを取り、Gmail API に base64url の raw を送る", async () => {
    const { calls, fetchFn } = fakeFetch();
    expect(await notifyGmail(env, input, fetchFn)).toEqual({ action: "sent" });
    expect(calls.map((c) => c.url)).toEqual([TOKEN_ENDPOINT, GMAIL_SEND_ENDPOINT]);
    expect(calls[0]?.body).toContain("grant_type=refresh_token");
    expect(calls[0]?.body).toContain("refresh_token=refresh-value");
    expect(calls[1]?.headers.Authorization).toBe("Bearer access-value");
    const raw = (JSON.parse(calls[1]?.body ?? "{}") as { raw: string }).raw;
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    const mail = decodeRaw(calls[1]);
    expect(mail).toContain("To: me@example.test");
    expect(mail).not.toContain("refresh-value");
    expect(mail).not.toContain("csecret-value");
  });

  it("環境変数が足りなければ、送らずに skipped (足りない名前だけを書く)", async () => {
    const { calls, fetchFn } = fakeFetch();
    for (const name of Object.keys(env)) {
      const partial = { ...env, [name]: undefined };
      const result = await notifyGmail(partial, input, fetchFn);
      expect(result).toMatchObject({ action: "skipped" });
      expect(JSON.stringify(result)).toContain(name);
    }
    expect(calls).toHaveLength(0);
  });

  it("API のエラーとトークンの失敗は failed。応答の本文もトークンも理由に出さない", async () => {
    const send = await notifyGmail(env, input, fakeFetch({ sendStatus: 403 }).fetchFn);
    expect(send).toMatchObject({ action: "failed" });
    expect(JSON.stringify(send)).toContain("403");
    expect(JSON.stringify(send)).toContain("自分宛てにしか送れません");
    expect(JSON.stringify(send)).not.toContain("response-body-secret");
    const token = await notifyGmail(env, input, fakeFetch({ tokenStatus: 400 }).fetchFn);
    expect(token).toMatchObject({ action: "failed" });
    expect(JSON.stringify(token)).toContain("invalid_grant");
    expect(JSON.stringify(token)).not.toContain("refresh-value");
  });

  it("vf notify は不正な種類・workflow なしをエラーにし、足りなければ警告で 0、送れなければサマリーに警告", async () => {
    const dir = await mkdtemp(join(tmpdir(), "notify-"));
    const summary = join(dir, "summary.md");
    const lines: string[] = [];
    const { calls, fetchFn } = fakeFetch();
    const base = { now: () => NOW, log: (m: string) => lines.push(m), fetch: fetchFn };
    const ok = ["notify", "--kind", "generate-failed", "--workflow", "generate", "--run-id", "r1"];
    expect(await main(["notify", "--kind", "nope", "--workflow", "p"], { ...base, env: {} })).toBe(
      1,
    );
    expect(await main(["notify", "--kind", "no-generation"], { ...base, env: {} })).toBe(1);
    expect(await main(ok, { ...base, env: { GITHUB_STEP_SUMMARY: summary } })).toBe(0);
    expect(calls).toHaveLength(0);
    expect(lines.join("\n")).toContain("警告");
    expect(await readFile(summary, "utf8")).toContain("通知を送っていません");

    const failing = fakeFetch({ sendStatus: 500 });
    const failed = {
      ...base,
      fetch: failing.fetchFn,
      env: { ...env, GITHUB_STEP_SUMMARY: summary },
    };
    expect(await main(ok, failed)).toBe(0);
    expect(await readFile(summary, "utf8")).toContain("通知を送れませんでした");

    const good = fakeFetch();
    expect(await main(ok, { ...base, fetch: good.fetchFn, env })).toBe(0);
    expect(decodeRaw(good.calls[1])).toContain("To: me@example.test");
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
