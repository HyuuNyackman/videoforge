import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { StateData, StarsSnapshot } from "../../state/index.js";
import type { SourceContext } from "../types.js";
import { GithubRateLimitError } from "./client.js";
import { expandQuery, parseGithubConfig } from "./config.js";
import { starsGain } from "./gain.js";
import { createGithubSource } from "./source.js";

const NOW = new Date("2026-11-30T03:00:00Z");
const config = parseGithubConfig({
  searches: [{ id: "s", query: "created:>{daysAgo:30} stars:>50" }],
  maxReadmeChars: 20,
});

function repo(name: string, stars: number, extra: Record<string, unknown> = {}) {
  return {
    full_name: name,
    html_url: `https://github.com/${name}`,
    description: `desc of ${name}`,
    language: "TypeScript",
    stargazers_count: stars,
    created_at: "2026-11-20T00:00:00Z",
    ...extra,
  };
}

function snap(date: string, stars: Record<string, number>): StarsSnapshot {
  return { schemaVersion: 1, date, stars };
}

function setup(opts: {
  search?: unknown[];
  repos?: Record<string, unknown>;
  snapshots?: StarsSnapshot[];
  readme?: Response;
  searchResponse?: Response;
}) {
  const data: StateData = { history: [], snapshots: opts.snapshots ?? [] };
  const store = {
    read: vi.fn(async () => structuredClone(data)),
    update: vi.fn(async (mutate: (d: StateData) => void) => mutate(data)),
  };
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    void init;
    if (url.pathname === "/search/repositories") {
      return opts.searchResponse ?? Response.json({ items: opts.search ?? [] });
    }
    if (url.pathname.endsWith("/readme")) return opts.readme ?? new Response("", { status: 404 });
    const slug = url.pathname.slice("/repos/".length);
    const found = opts.repos?.[slug];
    if (found) return Response.json(found);
    return new Response("{}", { status: 404 });
  });
  const warn = vi.fn();
  const ctx: SourceContext = { fetch: fetchMock as unknown as typeof fetch, warn };
  const source = createGithubSource({ config, store, token: "t", now: () => NOW });
  return { source, ctx, store, data, fetchMock, warn };
}

describe("createGithubSource", () => {
  it("fixture の応答から Candidate を作る", async () => {
    const fixture = JSON.parse(
      await readFile(new URL("./fixtures/search.json", import.meta.url), "utf8"),
    );
    const { source, ctx, fetchMock } = setup({ search: fixture.items });
    const candidates = await source.fetchCandidates(ctx);
    expect(candidates).toEqual([
      {
        key: "github:octo/hot",
        kind: "repo",
        sourceId: "github-search",
        title: "Octo/Hot",
        url: "https://github.com/Octo/Hot",
        description: "A hot repo",
        language: "TypeScript",
        stars: 900,
        starsGain: 90,
        publishedAt: "2026-11-20T00:00:00.000Z",
      },
      expect.objectContaining({ key: "github:octo/calm", starsGain: 10 }),
    ]);
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(url.searchParams.get("q")).toBe("created:>2026-10-31 stars:>50");
    expect(url.hostname).toBe("api.github.com");
  });

  it("archived・fork は飛ばし、警告を出す", async () => {
    const { source, ctx, warn } = setup({
      search: [
        repo("a/one", 100),
        repo("a/old", 100, { archived: true }),
        repo("a/fk", 5, { fork: true }),
      ],
    });
    const candidates = await source.fetchCandidates(ctx);
    expect(candidates.map((c) => c.key)).toEqual(["github:a/one"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("2 件"));
  });

  it("前日の記録があれば差を出し、なければ近似する。今日のスナップショットを書く", async () => {
    const { source, ctx, data } = setup({
      search: [repo("a/known", 150), repo("a/fresh", 100)],
      snapshots: [snap("2026-11-29", { "github:a/known": 120 })],
    });
    const candidates = await source.fetchCandidates(ctx);
    const gains = Object.fromEntries(candidates.map((c) => [c.key, c.starsGain]));
    expect(gains).toEqual({ "github:a/known": 30, "github:a/fresh": 10 });
    expect(candidates[0]!.key).toBe("github:a/known");
    expect(data.snapshots.at(-1)).toEqual(
      snap("2026-11-30", { "github:a/known": 150, "github:a/fresh": 100 }),
    );
  });

  it("検索から外れた前日のリポジトリは取り直して候補に入れる", async () => {
    const { source, ctx } = setup({
      search: [repo("a/new", 60)],
      repos: { "a/gone": repo("a/gone", 2000) },
      snapshots: [snap("2026-11-29", { "github:a/gone": 1900 })],
    });
    const candidates = await source.fetchCandidates(ctx);
    expect(candidates[0]).toMatchObject({ key: "github:a/gone", stars: 2000, starsGain: 100 });
  });

  it("スナップショットの保存に失敗しても候補を返し、警告する", async () => {
    const { source, ctx, store, warn } = setup({ search: [repo("a/one", 100)] });
    store.update.mockRejectedValueOnce(new Error("push 失敗"));
    expect(await source.fetchCandidates(ctx)).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("push 失敗"));
  });

  it("上限のエラーで、再試行の時刻つきで止まる", async () => {
    const reset = Math.floor(NOW.getTime() / 1000) + 600;
    const { source, ctx } = setup({
      searchResponse: new Response("{}", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
      }),
    });
    const error = await source.fetchCandidates(ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GithubRateLimitError);
    expect((error as Error).message).toContain(new Date(reset * 1000).toISOString());
  });

  it("権限などの 403 は上限のエラーにしない", async () => {
    const { source, ctx } = setup({ searchResponse: new Response("{}", { status: 403 }) });
    const error = await source.fetchCandidates(ctx).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(GithubRateLimitError);
    expect((error as Error).message).toContain("403");
  });

  it("トークンがないときは警告し、Authorization を付けない", async () => {
    const { ctx, fetchMock, warn } = setup({ search: [] });
    const source = createGithubSource({
      config,
      store: { read: async () => ({ history: [], snapshots: [] }), update: async () => {} },
      now: () => NOW,
    });
    await source.fetchCandidates(ctx);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("未認証"));
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.headers).not.toHaveProperty("Authorization");
  });

  it("README を上限の長さで付け、ライセンスを入れる。なければ説明にする", async () => {
    const { source, ctx } = setup({
      readme: new Response("# Title\n" + "x".repeat(100)),
      repos: { "a/one": repo("a/one", 1, { license: { spdx_id: "MIT" } }) },
    });
    const candidate = {
      key: "github:a/one",
      kind: "repo",
      sourceId: "github-search",
      title: "a/one",
      url: "https://github.com/a/one",
      description: "d",
    } as const;
    const detail = await source.fetchDetail(candidate, ctx);
    expect([...detail.excerpt]).toHaveLength(21);
    expect(detail.excerpt.endsWith("…")).toBe(true);
    expect(detail.license).toBe("MIT");

    const none = setup({});
    expect(await none.source.fetchDetail(candidate, none.ctx)).toEqual({ excerpt: "d" });
  });
});

describe("fetchDetail の材料", () => {
  const candidate = {
    key: "github:a/one",
    kind: "repo",
    sourceId: "github-search",
    title: "a/one",
    url: "https://github.com/a/one",
  } as const;

  /** パスごとの応答を返す fetch。呼んだパスを記録する */
  function detailSetup(
    routes: Record<string, Response | (() => Response)>,
    readmeCache?: Map<string, string | undefined>,
  ) {
    const paths: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input)).pathname;
      paths.push(path);
      const route = routes[path];
      if (!route) return new Response("{}", { status: 404 });
      return typeof route === "function" ? route() : route.clone();
    });
    const warn = vi.fn();
    const ctx: SourceContext = { fetch: fetchMock as unknown as typeof fetch, warn };
    const source = createGithubSource({
      config: parseGithubConfig({
        searches: [{ id: "s", query: "q" }],
        maxReleaseChars: 30,
        maxLanguages: 2,
        maxTopLevelEntries: 3,
      }),
      store: { read: async () => ({ history: [], snapshots: [] }), update: async () => {} },
      token: "t",
      now: () => NOW,
      ...(readmeCache ? { readmeCache } : {}),
    });
    return { source, ctx, paths, warn };
  }

  const full = {
    "/repos/a/one/readme": new Response("# One"),
    "/repos/a/one": Response.json(repo("a/one", 1, { license: { spdx_id: "MIT" } })),
    "/repos/a/one/releases/latest": Response.json({
      tag_name: "v1.2.0",
      name: "Streaming",
      published_at: "2026-11-20T00:00:00Z",
      body: "<p>Adds streaming.</p> " + "x".repeat(100),
    }),
    "/repos/a/one/languages": Response.json({ Rust: 100, TypeScript: 300, Shell: 5 }),
    "/repos/a/one/contents": Response.json([
      { name: "src", type: "dir" },
      { name: "README.md", type: "file" },
      { name: "docs", type: "dir" },
      { name: "LICENSE", type: "file" },
    ]),
  };

  it("リリースの注記・主な言語・最上位の項目・ライセンスを材料に付ける", async () => {
    const { source, ctx } = detailSetup(full);
    const detail = await source.fetchDetail(candidate, ctx);
    expect(detail.license).toBe("MIT");
    expect(detail.materials?.latestRelease).toMatchObject({
      tag: "v1.2.0",
      name: "Streaming",
      publishedAt: "2026-11-20T00:00:00Z",
    });
    expect([...detail.materials!.latestRelease!.body]).toHaveLength(31);
    expect(detail.materials?.latestRelease?.body.startsWith("Adds streaming.")).toBe(true);
    expect(detail.materials?.languages).toEqual([
      { name: "TypeScript", percent: 74.1 },
      { name: "Rust", percent: 24.7 },
    ]);
    expect(detail.materials?.topLevelEntries).toEqual(["src/", "README.md", "docs/"]);
  });

  it("リリースなどがなくても (404)、あるものだけで返す。警告も出さない", async () => {
    const { source, ctx, warn } = detailSetup({ "/repos/a/one/readme": new Response("# One") });
    const detail = await source.fetchDetail(candidate, ctx);
    expect(detail).toEqual({ excerpt: "# One" });
    expect(warn).not.toHaveBeenCalled();
  });

  it("1 回の呼び出しは 5 回 (README・リポジトリ・リリース・言語・最上位の項目)", async () => {
    const { source, ctx, paths } = detailSetup(full);
    await source.fetchDetail(candidate, ctx);
    expect(paths).toHaveLength(5);
  });

  it("足切りで取った README を使い回し、取り直さない", async () => {
    const cache = new Map<string, string | undefined>([["github:a/one", "# cached"]]);
    const { source, ctx, paths } = detailSetup(full, cache);
    const detail = await source.fetchDetail(candidate, ctx);
    expect(detail.excerpt).toBe("# cached");
    expect(paths).not.toContain("/repos/a/one/readme");
    expect(paths).toHaveLength(4);
  });

  it("上限に達したら投げる", async () => {
    const { source, ctx } = detailSetup({
      ...full,
      "/repos/a/one/languages": new Response("{}", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
      }),
    });
    await expect(source.fetchDetail(candidate, ctx)).rejects.toBeInstanceOf(GithubRateLimitError);
  });
});

describe("starsGain", () => {
  const today = "2026-11-30";
  it("前日との差", () => {
    expect(starsGain({ stars: 150, previous: { stars: 120, date: "2026-11-29" }, today })).toBe(30);
  });
  it("数日空いたときは 1 日あたり", () => {
    expect(starsGain({ stars: 150, previous: { stars: 120, date: "2026-11-27" }, today })).toBe(10);
  });
  it("減ったときは 0", () => {
    expect(starsGain({ stars: 100, previous: { stars: 120, date: "2026-11-29" }, today })).toBe(0);
  });
  it("前日がなければ 星 ÷ 作られてからの日数", () => {
    expect(starsGain({ stars: 100, today, createdAt: "2026-11-20T00:00:00Z" })).toBe(10);
  });
  it("今日作られたものは 1 日として扱う", () => {
    expect(starsGain({ stars: 80, today, createdAt: "2026-11-30T01:00:00Z" })).toBe(80);
  });
});

describe("expandQuery", () => {
  it("{daysAgo:N} を日付にする", () => {
    expect(expandQuery("pushed:>{daysAgo:7}", NOW)).toBe("pushed:>2026-11-23");
  });
});

describe("config/github.json", () => {
  it("設定として正しい", async () => {
    const raw = JSON.parse(
      await readFile(new URL("../../../config/github.json", import.meta.url), "utf8"),
    );
    expect(parseGithubConfig(raw).searches).toHaveLength(2);
  });
});
