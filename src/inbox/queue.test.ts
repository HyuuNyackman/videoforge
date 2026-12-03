import { randomBytes } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InboxCryptoError } from "./crypto.js";
import type { Note } from "./note.js";
import {
  addNotes,
  InboxStore,
  markUsed,
  QUEUE_FILE,
  unusedItems,
  type BranchLike,
} from "./queue.js";

const notes: Note[] = [
  { id: "n1", title: "ひみつの題 1", urls: ["https://example.com/secret-1"] },
  { id: "n2", title: "ひみつの題 2", urls: ["https://github.com/acme/widget"] },
];

/** 一時ディレクトリを `state` ブランチの代わりにする */
async function fakeBranch() {
  const dir = await mkdtemp(join(tmpdir(), "vf-queue-"));
  let writes = 0;
  const branch: BranchLike = {
    read: (fn) => fn(dir),
    update: async (mutate) => {
      await mutate(dir);
      writes += 1;
    },
  };
  return { dir, branch, writes: () => writes };
}

describe("待ち行列", () => {
  it("同じメモは足し直さず、使ったメモは未使用から外れる", () => {
    const queue = { schemaVersion: 1 as const, items: [] };
    expect(addNotes(queue, notes, "2026-12-01")).toBe(2);
    expect(addNotes(queue, notes, "2026-12-02")).toBe(0);
    expect(markUsed(queue, ["n1"], "https://example.com/secret-1", "2026-12-03")).toBe(1);
    expect(unusedItems(queue).map((i) => i.id)).toEqual(["n2"]);
    // 二度は印を付けない
    expect(markUsed(queue, ["n1"], "x", "2026-12-04")).toBe(0);
  });

  it("暗号化して置く。ファイルに題・URL の平文はなく、同じ鍵で読み戻せる", async () => {
    const { dir, branch } = await fakeBranch();
    const store = new InboxStore(branch, randomBytes(32));
    const key = randomBytes(32);
    const keyed = new InboxStore(branch, key);
    await keyed.update((q) => addNotes(q, notes, "2026-12-01") > 0);
    const raw = await readFile(join(dir, QUEUE_FILE), "utf8");
    expect(raw).not.toMatch(/ひみつ|example\.com|acme|widget/);
    expect((await keyed.read()).items.map((i) => i.id)).toEqual(["n1", "n2"]);
    // 違う鍵では読めない (上書きもしない)
    await expect(store.read()).rejects.toBeInstanceOf(InboxCryptoError);
    await expect(store.update(() => true)).rejects.toBeInstanceOf(InboxCryptoError);
    expect((await keyed.read()).items).toHaveLength(2);
  });

  it("変更がなければ書かない (nonce の違いだけの更新を作らない)", async () => {
    const { dir, branch } = await fakeBranch();
    const store = new InboxStore(branch, randomBytes(32));
    await store.update((q) => addNotes(q, notes, "2026-12-01") > 0);
    const before = await readFile(join(dir, QUEUE_FILE), "utf8");
    await store.update((q) => addNotes(q, notes, "2026-12-02") > 0);
    expect(await readFile(join(dir, QUEUE_FILE), "utf8")).toBe(before);
  });

  it("書くたびに nonce を作り直す", async () => {
    const { dir, branch } = await fakeBranch();
    const store = new InboxStore(branch, randomBytes(32));
    await store.update((q) => addNotes(q, [notes[0]!], "2026-12-01") > 0);
    const first = JSON.parse(await readFile(join(dir, QUEUE_FILE), "utf8")).nonce;
    await store.update((q) => addNotes(q, [notes[1]!], "2026-12-01") > 0);
    expect(JSON.parse(await readFile(join(dir, QUEUE_FILE), "utf8")).nonce).not.toBe(first);
  });
});

describe("state ブランチ (ローカルの bare リポジトリ)", () => {
  it("暗号化した待ち行列だけがコミットされ、ほかの状態の更新で消えない", async () => {
    const { execFileSync } = await import("node:child_process");
    const { StateStore, GitBranch, STATE_BRANCH } = await import("../state/index.js");
    const root = await mkdtemp(join(tmpdir(), "vf-queue-git-"));
    const remote = join(root, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", remote]);
    const key = randomBytes(32);
    const inbox = new InboxStore(
      new GitBranch({ remote, branch: STATE_BRANCH, retryDelayMs: 0 }),
      key,
    );
    await inbox.update((q) => addNotes(q, notes, "2026-12-01") > 0);
    await new StateStore({ remote, retryDelayMs: 0 }).update((data) => {
      data.history.push({ key: "github:a/b", status: "selected", date: "2026-12-01", runId: "r" });
    });
    expect((await inbox.read()).items).toHaveLength(2);
    const tracked = execFileSync("git", [
      "-C",
      remote,
      "ls-tree",
      "-r",
      "--name-only",
      STATE_BRANCH,
    ])
      .toString()
      .split("\n");
    expect(tracked).toContain(QUEUE_FILE);
    const blob = execFileSync("git", [
      "-C",
      remote,
      "show",
      `${STATE_BRANCH}:${QUEUE_FILE}`,
    ]).toString();
    expect(blob).not.toMatch(/ひみつ|example\.com|acme/);
  });
});
