import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { InboxQueue } from "../inbox/index.js";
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
