import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  excludedKeys,
  recordPublished,
  recordUploaded,
  recordSelected,
  setSnapshot,
} from "./data.js";
import type { StateData } from "./schema.js";
import { redactCredentials, StateError } from "./git-branch.js";
import { StateStore } from "./store.js";

let root: string;
let remote: string;

const NOW = new Date("2026-12-01T03:00:00Z");

function store(options: Partial<ConstructorParameters<typeof StateStore>[0]> = {}): StateStore {
  return new StateStore({
    remote,
    retryDelayMs: 0,
    now: () => NOW,
    tempRoot: root,
    ...options,
  });
}

const git = (...args: string[]) => execFileSync("git", ["-C", remote, ...args]).toString();

const snap = (date: string, stars: Record<string, number> = { "github:a/b": 1 }) =>
  ({ schemaVersion: 1, date, stars }) as const;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vf-state-test-"));
  remote = join(root, "remote.git");
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("read / 初回の作成", () => {
  it("ブランチがなければ空の状態を返し、ブランチは作らない", async () => {
    expect(await store().read()).toEqual({ history: [], snapshots: [] });
    expect(git("branch", "--list")).toBe("");
  });

  it("初回の update で孤立したブランチ state を作る", async () => {
    await store().update((data) => {
      setSnapshot(data, snap("2026-12-01"));
      recordSelected(data, { key: "github:a/b", runId: "r1", date: "2026-12-01" });
    });
    expect(git("branch", "--list").trim()).toBe("state");
    // 親のないコミットが 1 つだけ
    expect(git("rev-list", "--parents", "state").trim().split(" ")).toHaveLength(1);
    expect(git("ls-tree", "-r", "--name-only", "state").trim().split("\n")).toEqual([
      "history.json",
      "stars/2026-12-01.json",
    ]);
  });

  it("書いた内容を読み戻せ、コミットが積み上がる", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-11-30")));
    await store().update((data) => setSnapshot(data, snap("2026-12-01", { "github:c/d": 5 })));
    const data = await store().read();
    expect(data.snapshots.map((s) => s.date)).toEqual(["2026-11-30", "2026-12-01"]);
    expect(data.snapshots[1]?.stars).toEqual({ "github:c/d": 5 });
    expect(git("rev-list", "--count", "state").trim()).toBe("2");
  });

  it("変更がなければコミットしない", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-12-01")));
    await store().update((data) => setSnapshot(data, snap("2026-12-01")));
    expect(git("rev-list", "--count", "state").trim()).toBe("1");
  });

  it("作業用ディレクトリを残さない", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-12-01")));
    await store().read();
    expect((await readdir(root)).filter((n) => n.startsWith("videoforge-state-"))).toEqual([]);
  });

  it("壊れたファイルは黙って捨てずエラーにする", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-12-01")));
    const work = join(root, "work");
    execFileSync("git", ["clone", "--quiet", "-b", "state", remote, work]);
    execFileSync("git", ["-C", work, "config", "user.name", "t"]);
    execFileSync("git", ["-C", work, "config", "user.email", "t@example.com"]);
    execFileSync("sh", ["-c", `echo '{' > history.json`], { cwd: work });
    execFileSync("git", ["-C", work, "commit", "--quiet", "-am", "broken"]);
    execFileSync("git", ["-C", work, "push", "--quiet", "origin", "state"]);
    await expect(store().read()).rejects.toThrow(StateError);
  });
});

describe("古いスナップショットの削除", () => {
  it("30 日より古いスナップショットを消し、30 日前のものは残す", async () => {
    await store().update((data) => {
      for (const d of ["2026-10-31", "2026-11-01", "2026-11-30"]) setSnapshot(data, snap(d));
    });
    // 2026-12-01 の 30 日前は 2026-11-01
    expect((await store().read()).snapshots.map((s) => s.date)).toEqual([
      "2026-11-01",
      "2026-11-30",
    ]);
    expect(git("ls-tree", "-r", "--name-only", "state")).not.toContain("2026-10-31");
  });

  it("履歴は消さない", async () => {
    await store().update((data) =>
      recordPublished(data, { key: "github:a/b", runId: "old", date: "2025-01-01" }),
    );
    expect((await store().read()).history).toHaveLength(1);
  });
});

describe("題材の状態", () => {
  it("selected を published に進める (同じ runId は 1 件)", async () => {
    const entry = { key: "github:a/b", runId: "r1", date: "2026-12-01" };
    await store().update((data) => recordSelected(data, entry));
    await store().update((data) =>
      recordPublished(data, { ...entry, date: "2026-12-02", videoIds: { landscape: "vid1" } }),
    );
    expect((await store().read()).history).toEqual([
      { ...entry, status: "published", date: "2026-12-02", videoIds: { landscape: "vid1" } },
    ]);
  });

  it("published を selected に戻さない", () => {
    const data: StateData = { history: [], snapshots: [] };
    const entry = { key: "k", runId: "r", date: "2026-12-01" };
    recordPublished(data, entry);
    recordSelected(data, entry);
    expect(data.history[0]?.status).toBe("published");
  });

  it("uploaded は ID を足し、published に進められるが、selected には戻らない", () => {
    const data: StateData = { history: [], snapshots: [] };
    const entry = { key: "k", runId: "r", date: "2026-12-01" };
    recordSelected(data, entry);
    recordUploaded(data, { ...entry, videoIds: { landscape: "L" } });
    recordUploaded(data, { ...entry, videoIds: { shorts: "S" } });
    recordSelected(data, entry);
    expect(data.history).toEqual([
      { ...entry, status: "uploaded", videoIds: { landscape: "L", shorts: "S" } },
    ]);
    recordPublished(data, { ...entry, videoIds: { landscape: "L", shorts: "S" } });
    recordUploaded(data, { ...entry, videoIds: { landscape: "L" } });
    expect(data.history[0]?.status).toBe("published");
    expect(data.history[0]?.videoIds).toEqual({ landscape: "L", shorts: "S" });
  });

  it("excludedKeys は published を 90 日、selected を 3 日見る", () => {
    const data: StateData = { history: [], snapshots: [] };
    recordPublished(data, { key: "pub-in", runId: "1", date: "2026-09-02" });
    recordPublished(data, { key: "pub-out", runId: "2", date: "2026-09-01" });
    recordSelected(data, { key: "sel-in", runId: "3", date: "2026-11-28" });
    recordSelected(data, { key: "sel-out", runId: "4", date: "2026-11-27" });
    const keys = excludedKeys(data.history, "2026-12-01", { publishedDays: 90, selectedDays: 3 });
    expect([...keys].sort()).toEqual(["pub-in", "sel-in"]);
  });
});

describe("push の競合", () => {
  it("競合したら取り直して mutate をやり直し、両方の書き込みが残る", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-11-30")));
    let calls = 0;
    await store().update(async (data) => {
      calls++;
      if (calls === 1) {
        // 読んだ後に、別の書き手が先に push する
        await store().update((d) =>
          recordSelected(d, { key: "other", runId: "x", date: "2026-12-01" }),
        );
      }
      recordSelected(data, { key: "mine", runId: "y", date: "2026-12-01" });
    });
    expect(calls).toBe(2);
    const keys = (await store().read()).history.map((e) => e.key).sort();
    expect(keys).toEqual(["mine", "other"]);
  });

  it("初回の作成で競合しても、取り直して通る", async () => {
    let calls = 0;
    await store().update(async (data) => {
      calls++;
      if (calls === 1) {
        await store().update((d) =>
          recordSelected(d, { key: "other", runId: "x", date: "2026-12-01" }),
        );
      }
      recordSelected(data, { key: "mine", runId: "y", date: "2026-12-01" });
    });
    expect(calls).toBe(2);
    expect((await store().read()).history).toHaveLength(2);
  });

  it("上限を超えて競合し続けたらエラーにする", async () => {
    await store().update((data) => setSnapshot(data, snap("2026-11-30")));
    let calls = 0;
    await expect(
      store({ maxPushAttempts: 3 }).update(async (data) => {
        calls++;
        await store().update((d) =>
          recordSelected(d, { key: `other-${calls}`, runId: `x${calls}`, date: "2026-12-01" }),
        );
        recordSelected(data, { key: "mine", runId: "y", date: "2026-12-01" });
      }),
    ).rejects.toThrow(/3 回続けて競合/);
    expect(calls).toBe(3);
    // 自分の書き込みは入っていない
    expect((await store().read()).history.some((e) => e.key === "mine")).toBe(false);
  });

  it("競合以外の失敗は再試行せずに投げる", async () => {
    let calls = 0;
    const bad = store({ remote: join(root, "missing.git") });
    await expect(
      bad.update(() => {
        calls++;
      }),
    ).rejects.toThrow(StateError);
    expect(calls).toBe(0);
  });

  it("エラーの文面から URL の認証情報を消す", () => {
    const text = redactCredentials(
      "fatal: unable to access 'https://user:secret@example.com/x.git/'",
    );
    expect(text).not.toContain("secret");
    expect(text).toContain("https://***@example.com/x.git/");
  });
});
