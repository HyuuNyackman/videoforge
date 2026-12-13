import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { InboxQueue } from "../inbox/index.js";
import { llmProviderFromArgs, localInboxFromArgs } from "./inbox.js";
import { main } from "./main.js";

async function vault() {
  const dir = await mkdtemp(join(tmpdir(), "vf-vault-"));
  await mkdir(join(dir, "Inbox"));
  await writeFile(
    join(dir, "Inbox", "ダミー.md"),
    "# ひみつの題\nひみつの文\nhttps://example.com/secret-url\n",
  );
  await writeFile(join(dir, "Inbox", "url なし.md"), "# 題だけ\n本文");
  return dir;
}

function fakeStore() {
  const queue: InboxQueue = { schemaVersion: 1, items: [] };
  return {
    queue,
    store: {
      read: async () => queue,
      update: async (mutate: (q: InboxQueue) => boolean) => void mutate(queue),
    },
  };
}

describe("vf inbox push", () => {
  it("題と URL だけを待ち行列に足し、ログには数だけ出す。もう一度でも足し直さない", async () => {
    const dir = await vault();
    const { queue, store } = fakeStore();
    const lines: string[] = [];
    const run = () =>
      main(["inbox", "push", "--vault", dir], { log: (m) => lines.push(m), env: {}, inbox: store });
    expect(await run()).toBe(0);
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]).toMatchObject({
      title: "ひみつの題",
      urls: ["https://example.com/secret-url"],
    });
    expect(JSON.stringify(queue)).not.toContain("ひみつの文");
    expect(lines.join("\n")).toContain("1 件を足しました");
    expect(lines.join("\n")).not.toMatch(/ひみつ|secret|ダミー/);
    lines.length = 0;
    expect(await run()).toBe(0);
    expect(queue.items).toHaveLength(1);
    expect(lines.join("\n")).toContain("0 件を足しました");
  });

  it("鍵がなければ、エラーで止まる (state には何も書かない)", async () => {
    const dir = await vault();
    const lines: string[] = [];
    const code = await main(["inbox", "push", "--vault", dir], {
      log: (m) => lines.push(m),
      env: { STATE_REMOTE: "/nonexistent" },
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("VF_INBOX_KEY がありません");
  });

  it("鍵の形が違うときは、鍵を出さずに止まる", async () => {
    const dir = await vault();
    const lines: string[] = [];
    const bad = "bm90LTMyLWJ5dGVz";
    const code = await main(["inbox", "push", "--vault", dir], {
      log: (m) => lines.push(m),
      env: { STATE_REMOTE: "/nonexistent", VF_INBOX_KEY: bad },
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).not.toContain(bad);
  });

  it("dry-run では読んで数を出すだけで、足さない", async () => {
    const dir = await vault();
    const { queue, store } = fakeStore();
    const lines: string[] = [];
    const code = await main(["inbox", "push", "--vault", dir, "--dry-run"], {
      log: (m) => lines.push(m),
      env: { VF_INBOX_KEY: randomBytes(32).toString("base64") },
      inbox: store,
    });
    expect(code).toBe(0);
    expect(queue.items).toHaveLength(0);
  });

  it("Inbox がなければエラー、--vault がなければ使い方", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-vault-"));
    const lines: string[] = [];
    expect(
      await main(["inbox", "push", "--vault", dir], { log: (m) => lines.push(m), env: {} }),
    ).toBe(1);
    expect(await main(["inbox", "push"], { log: (m) => lines.push(m), env: {} })).toBe(2);
  });
});

describe("手元のメモ (--inbox-vault / --inbox-note)", () => {
  const base = { command: "generate", vault: undefined, inbox: undefined, note: undefined };

  it("指定がなければ何もしない", async () => {
    expect(await localInboxFromArgs(base, {})).toBeUndefined();
  });

  it("vault があれば、Inbox の場所を返す (既定は Inbox)", async () => {
    const dir = await vault();
    expect(await localInboxFromArgs({ ...base, vault: dir }, {})).toEqual({
      dir: join(dir, "Inbox"),
    });
    expect(await localInboxFromArgs({ ...base, vault: dir, note: "ダミー.md" }, {})).toEqual({
      dir: join(dir, "Inbox"),
      note: "ダミー.md",
    });
  });

  it("GitHub Actions では、vault の指定を拒否する", async () => {
    const dir = await vault();
    await expect(
      localInboxFromArgs({ ...base, vault: dir }, { GITHUB_ACTIONS: "true" }),
    ).rejects.toThrow("GitHub Actions では使えません");
  });

  it("generate 以外と、vault のない --inbox-note・--inbox は拒否する", async () => {
    const dir = await vault();
    await expect(
      localInboxFromArgs({ ...base, command: "publish", vault: dir }, {}),
    ).rejects.toThrow("generate だけ");
    await expect(localInboxFromArgs({ ...base, note: "x.md" }, {})).rejects.toThrow(
      "--inbox-vault が要ります",
    );
    await expect(localInboxFromArgs({ ...base, inbox: "Inbox" }, {})).rejects.toThrow(
      "--inbox-vault と一緒",
    );
  });

  it("Inbox がなければ、場所を書いて失敗する", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-novault-"));
    await expect(localInboxFromArgs({ ...base, vault: dir }, {})).rejects.toThrow(
      "Inbox のディレクトリが見つかりません",
    );
  });

  it("main は CI で vault を使うと、段階を動かさずに 1 を返す", async () => {
    const dir = await vault();
    const lines: string[] = [];
    const code = await main(["generate", "--run-id", "r1", "--inbox-vault", dir], {
      log: (m) => lines.push(m),
      env: { GITHUB_ACTIONS: "true" },
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).not.toMatch(/ひみつ|secret|ダミー/);
  });
});

describe("llmProviderFromArgs", () => {
  const base = { llm: undefined, inboxBody: false, hasInboxVault: false };

  it("指定がなければ undefined (今までの動き)", () => {
    expect(llmProviderFromArgs(base, {})).toBeUndefined();
  });

  it("--llm か VF_LLM で claude-code を選べる。知らない値は断る", () => {
    expect(llmProviderFromArgs({ ...base, llm: "claude-code" }, {})).toBe("claude-code");
    expect(llmProviderFromArgs(base, { VF_LLM: "claude-code" })).toBe("claude-code");
    expect(() => llmProviderFromArgs({ ...base, llm: "gemini" }, {})).toThrow("指定できない値");
  });

  it("GitHub Actions では claude-code を断る", () => {
    expect(() =>
      llmProviderFromArgs({ ...base, llm: "claude-code" }, { GITHUB_ACTIONS: "true" }),
    ).toThrow("手元の実行だけ");
  });

  it("--inbox-body は --inbox-vault と claude-code が揃うときだけ", () => {
    const body = { ...base, inboxBody: true };
    expect(() => llmProviderFromArgs({ ...body, llm: "claude-code" }, {})).toThrow(
      "--inbox-vault が要ります",
    );
    expect(() => llmProviderFromArgs({ ...body, hasInboxVault: true }, {})).toThrow(
      "--llm claude-code が要ります",
    );
    expect(llmProviderFromArgs({ ...body, hasInboxVault: true, llm: "claude-code" }, {})).toBe(
      "claude-code",
    );
  });

  it("main は CI で --llm claude-code を使うと、段階を動かさずに 1 を返す", async () => {
    const lines: string[] = [];
    const code = await main(["generate", "--run-id", "r1", "--llm", "claude-code"], {
      log: (m) => lines.push(m),
      env: { GITHUB_ACTIONS: "true" },
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("手元の実行だけ");
  });
});
