import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadInboxCandidates, loadVaultInboxCandidates } from "./candidates.js";
import { addNotes, InboxStore, type BranchLike } from "./queue.js";

async function storeWith(notes: Parameters<typeof addNotes>[1]) {
  const dir = await mkdtemp(join(tmpdir(), "vf-cand-"));
  const branch: BranchLike = { read: (fn) => fn(dir), update: async (m) => void (await m(dir)) };
  const store = new InboxStore(branch, randomBytes(32));
  await store.update((q) => addNotes(q, notes, "2026-12-01") > 0);
  return store;
}

const HTML = `<html><head><title> 公開の題 &amp; 副題 </title>
<meta name="description" content="公開の説明"></head><body>本文</body></html>`;

function fetchMock(routes: Record<string, () => Response>) {
  return vi.fn(async (input: string | URL | Request) => {
    const route = routes[String(input)];
    if (!route) return new Response("", { status: 404 });
    return route();
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("loadInboxCandidates", () => {
  const notes = [
    { id: "n1", title: "ひみつの題 1", urls: ["https://example.com/post"] },
    { id: "n2", title: "ひみつの題 2", urls: ["https://github.com/Acme/Widget"] },
    { id: "n3", title: "ひみつの題 3", urls: ["https://gone.example/x"] },
  ];

  it("候補の題・説明は URL 先の公開の情報だけで、メモの題は使わない。取れない URL は数だけ警告する", async () => {
    const store = await storeWith(notes);
    const warn = vi.fn();
    const fetch = fetchMock({
      "https://example.com/post": () => new Response(HTML),
      "https://api.github.com/repos/acme/widget": () =>
        new Response(
          JSON.stringify({
            full_name: "Acme/Widget",
            html_url: "https://github.com/Acme/Widget",
            description: "小さな部品",
            stargazers_count: 42,
            language: "TypeScript",
          }),
        ),
    });
    const { candidates } = await loadInboxCandidates({
      store,
      fetch,
      maxCandidates: 10,
      warn,
    });
    expect(candidates.map((c) => ({ key: c.key, title: c.title, sourceId: c.sourceId }))).toEqual([
      { key: "https://example.com/post", title: "公開の題 & 副題", sourceId: "rss" },
      { key: "github:acme/widget", title: "Acme/Widget", sourceId: "github-search" },
    ]);
    expect(JSON.stringify(candidates)).not.toContain("ひみつ");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("1 件");
    expect(warn.mock.calls[0]![0]).not.toContain("gone.example");
    // 外へ出る HTTP は、自分を名乗る User-Agent を付ける
    const init = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]![1];
    expect((init.headers as Record<string, string>)["user-agent"]).toMatch(/^videoforge\//);
  });

  it("選ばれた題材に対応するメモを使った印にし、二度は候補に出ない", async () => {
    const store = await storeWith(notes.slice(0, 1));
    const fetch = fetchMock({ "https://example.com/post": () => new Response(HTML) });
    const options = { store, fetch, maxCandidates: 10, warn: () => {} };
    const first = await loadInboxCandidates(options);
    await first.markUsed("https://example.com/post", "2026-12-02");
    expect((await store.read()).items[0]).toMatchObject({ usedAt: "2026-12-02" });
    expect((await loadInboxCandidates(options)).candidates).toEqual([]);
    // 関係のないキーでは何も変えない
    await first.markUsed("https://other.example/", "2026-12-03");
  });

  it("候補にする URL の数に上限がある (足した順)", async () => {
    const store = await storeWith(notes);
    const fetch = fetchMock({ "https://example.com/post": () => new Response(HTML) });
    const { candidates } = await loadInboxCandidates({
      store,
      fetch,
      maxCandidates: 1,
      warn: () => {},
    });
    expect(candidates).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("loadVaultInboxCandidates", () => {
  const BODY = "ひみつの本文はここ";

  async function vaultWith(files: Record<string, string>) {
    const dir = await mkdtemp(join(tmpdir(), "vf-vault-cand-"));
    await mkdir(join(dir, "Inbox"));
    for (const [name, text] of Object.entries(files)) {
      await writeFile(join(dir, "Inbox", name), text);
    }
    return join(dir, "Inbox");
  }

  it("メモの題・本文は候補にも警告にも出さず、URL 先の公開の情報だけで候補を作る", async () => {
    const dir = await vaultWith({
      "a.md": `# ひみつの題\n${BODY}\nhttps://example.com/post\nhttps://gone.example/x\n`,
      "b.md": `# 別の題\nhttps://github.com/Acme/Widget\n`,
    });
    const warn = vi.fn();
    const fetch = fetchMock({
      "https://example.com/post": () => new Response(HTML),
      "https://api.github.com/repos/acme/widget": () =>
        new Response(
          JSON.stringify({
            full_name: "Acme/Widget",
            html_url: "https://github.com/Acme/Widget",
            description: "小さな部品",
          }),
        ),
    });
    const inbox = await loadVaultInboxCandidates({
      dir,
      fetch,
      maxCandidates: 10,
      warn,
    });
    expect(inbox.candidates.map((c) => c.key)).toEqual([
      "https://example.com/post",
      "github:acme/widget",
    ]);
    const dumped = JSON.stringify(inbox.candidates) + JSON.stringify(warn.mock.calls);
    expect(dumped).not.toContain(BODY);
    expect(dumped).not.toContain("ひみつ");
    expect(dumped).not.toContain("別の題");
    expect(dumped).not.toContain("gone.example");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("1 件");
  });

  it("note を指定すると、そのメモの URL だけを候補にする", async () => {
    const dir = await vaultWith({
      "a.md": "# A\nhttps://example.com/post\n",
      "b.md": "# B\nhttps://github.com/Acme/Widget\n",
    });
    const fetch = fetchMock({
      "https://api.github.com/repos/acme/widget": () =>
        new Response(
          JSON.stringify({ full_name: "Acme/Widget", html_url: "https://github.com/Acme/Widget" }),
        ),
    });
    const inbox = await loadVaultInboxCandidates({
      dir,
      note: "b.md",
      fetch,
      maxCandidates: 10,
      warn: () => {},
    });
    expect(inbox.candidates.map((c) => c.key)).toEqual(["github:acme/widget"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("指定のメモがないか URL がないときは、理由に題を入れずに失敗する", async () => {
    const dir = await vaultWith({ "url なし.md": "# 題だけ\n本文\n" });
    const options = { dir, fetch: fetchMock({}), maxCandidates: 10, warn: () => {} };
    await expect(loadVaultInboxCandidates({ ...options, note: "url なし.md" })).rejects.toThrow(
      "題材にできません",
    );
    await expect(loadVaultInboxCandidates({ ...options, note: "ない.md" })).rejects.toThrow(
      "題材にできません",
    );
  });

  it("vault は書き換えず、使った印の関数は何もしない", async () => {
    const dir = await vaultWith({ "a.md": "# A\nhttps://example.com/post\n" });
    const fetch = fetchMock({ "https://example.com/post": () => new Response(HTML) });
    const inbox = await loadVaultInboxCandidates({ dir, fetch, maxCandidates: 10, warn: () => {} });
    await expect(inbox.markUsed("https://example.com/post", "2026-12-05")).resolves.toBeUndefined();
    const again = await loadVaultInboxCandidates({ dir, fetch, maxCandidates: 10, warn: () => {} });
    expect(again.candidates).toHaveLength(1);
  });
});
