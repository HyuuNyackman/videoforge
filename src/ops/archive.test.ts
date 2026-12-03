import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../cli/main.js";
import { Config } from "../core/config.js";
import { ARTICLE_BODY_FILE } from "../script/stage.js";
import {
  ARCHIVE_ALLOWLIST,
  ArchiveManifest,
  ArchiveStore,
  archiveRunPath,
  isHeavyFile,
  stageArchive,
} from "./archive.js";

const RUN_ID = "20261201-abcd1234";
const NOW = new Date("2026-12-01T03:00:00Z");

let root: string;
let runDir: string;
let remote: string;

const git = (...args: string[]) => execFileSync("git", ["-C", remote, ...args]).toString();

async function put(rel: string, content: string | Uint8Array) {
  const path = join(runDir, rel);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vf-archive-test-"));
  runDir = join(root, "runs", RUN_ID);
  remote = join(root, "remote.git");
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
  // 軽いものと重いものを混ぜて置く
  await put("topic.json", '{"key":"github:a/b"}');
  await put("script.json", '{"title":"題"}');
  await put(
    "script.check.json",
    JSON.stringify({
      client: "gemini",
      model: "gemini-3.8-flash",
      attempts: 1,
      promptVersion: "p1",
    }),
  );
  await put("script.facts.json", "{}");
  await put("script.outline.json", "{}");
  await put("script.draft.json", "{}");
  await put("script.review.json", "{}");
  await put("shorts-status.json", '{"schemaVersion":1,"status":"made"}');
  await put("render-input/render-input.json", "{}");
  await put("render-input/audio/l1.wav", new Uint8Array(1000));
  await put("landscape.mp4", new Uint8Array(5000));
  await put("shorts.mp4", new Uint8Array(5000));
  await put("thumbnail.png", new Uint8Array(500));
  await put("upload.json", '{"uploads":{"landscape":{"sessionUrl":"https://secret"}}}');
  await put("upload.public.json", '{"uploads":{"landscape":{"videoId":"v1"}}}');
  await put("candidates.json", "[]");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function tree(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await tree(dir, rel)));
    else out.push(rel);
  }
  return out.sort();
}

describe("許可の一覧", () => {
  it("動画・音声・画像を含まない", () => {
    expect(ARCHIVE_ALLOWLIST.filter(isHeavyFile)).toEqual([]);
    expect(ARCHIVE_ALLOWLIST).not.toContain("upload.json");
  });

  it("集めたものに、動画・音声・画像・再開用の記録・許可にないファイルが入らない", async () => {
    const out = join(root, "out");
    const { files } = await stageArchive({ runDir, outDir: out });
    const names = await tree(out);
    expect(names).toEqual([
      "render-input/render-input.json",
      "script.check.json",
      "script.draft.json",
      "script.facts.json",
      "script.json",
      "script.outline.json",
      "script.review.json",
      "shorts-status.json",
      "topic.json",
      "upload.public.json",
    ]);
    expect(names.filter(isHeavyFile)).toEqual([]);
    expect(files.map((f) => f.path).sort()).toEqual(names);
  });
});

describe("記事の本文", () => {
  it("許可の一覧になく、実行のディレクトリにあっても archive に入らない", async () => {
    expect(ARCHIVE_ALLOWLIST).not.toContain(ARTICLE_BODY_FILE);
    await put(ARTICLE_BODY_FILE, "記事の本文");
    const out = join(root, "out-body");
    await stageArchive({ runDir, outDir: out });
    expect(await tree(out)).not.toContain(ARTICLE_BODY_FILE);
  });
});

describe("manifest", () => {
  it("SHA・モデル名・版・設定・大きさが入る", async () => {
    const config = Config.parse({ sources: ["rss"] });
    const out = join(root, "out");
    const { files, totalBytes } = await stageArchive({
      runDir,
      outDir: out,
      manifest: {
        runId: RUN_ID,
        config,
        now: NOW,
        sha: "0123abcd",
        remotionVersion: "4.0.547",
        engineVersion: "0.26.2",
      },
    });
    const manifest = ArchiveManifest.parse(
      JSON.parse(await readFile(join(out, "manifest.json"), "utf8")),
    );
    expect(manifest.code.sha).toBe("0123abcd");
    expect(manifest.llm).toMatchObject({ client: "gemini", model: "gemini-3.8-flash" });
    expect(manifest.speech.engineVersion).toBe("0.26.2");
    expect(manifest.speech.voices).toEqual(config.speech.voices);
    expect(manifest.remotion.version).toBe("4.0.547");
    expect(manifest.config).toEqual(JSON.parse(JSON.stringify(config)));
    expect(files.at(-1)?.path).toBe("manifest.json");
    expect(totalBytes).toBe(files.reduce((s, f) => s + f.bytes, 0));
    expect(totalBytes).toBeLessThan(10_000);
  });

  it("台本の前に止まった実行は、llm が null", async () => {
    await rm(join(runDir, "script.check.json"));
    const config = Config.parse({ sources: ["rss"] });
    const out = join(root, "out");
    await stageArchive({
      runDir,
      outDir: out,
      manifest: {
        runId: RUN_ID,
        config,
        now: NOW,
        sha: "x",
        remotionVersion: "4",
        engineVersion: null,
      },
    });
    const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
    expect(manifest.llm).toBeNull();
  });
});

describe("push", () => {
  const store = () => new ArchiveStore({ remote, retryDelayMs: 0, tempRoot: root });

  it("孤立ブランチ archive の runs/<日付>/<runId>/ に置く", async () => {
    const out = join(root, "out");
    await stageArchive({ runDir, outDir: out });
    await store().push({ runId: RUN_ID, dir: out, fallbackDate: "2026-12-01" });
    expect(git("rev-list", "--parents", "archive").trim().split(" ")).toHaveLength(1);
    const files = git("ls-tree", "-r", "--name-only", "archive").trim().split("\n");
    expect(files).toContain(`runs/2026-12-01/${RUN_ID}/script.json`);
    expect(files.every((f) => f.startsWith(`runs/2026-12-01/${RUN_ID}/`))).toBe(true);
    expect(files.filter(isHeavyFile)).toEqual([]);
  });

  it("あとから足した投稿の結果は、生成のファイルを残して足される", async () => {
    const out = join(root, "out");
    await stageArchive({ runDir, outDir: out });
    await store().push({ runId: RUN_ID, dir: out, fallbackDate: "2026-12-01" });
    const later = join(root, "later");
    await mkdir(later);
    await writeFile(join(later, "publish.json"), "{}");
    await store().push({ runId: RUN_ID, dir: later, fallbackDate: "2026-12-01" });
    const files = git("ls-tree", "-r", "--name-only", "archive").trim().split("\n");
    expect(files).toContain(`runs/2026-12-01/${RUN_ID}/publish.json`);
    expect(files).toContain(`runs/2026-12-01/${RUN_ID}/topic.json`);
  });

  it("許可にないファイルは置かない", async () => {
    const dir = join(root, "bad");
    await mkdir(dir);
    await writeFile(join(dir, "landscape.mp4"), "x");
    await expect(store().push({ runId: RUN_ID, dir, fallbackDate: "2026-12-01" })).rejects.toThrow(
      /置けないファイル/,
    );
    expect(git("branch", "--list")).toBe("");
  });

  it("競合したら取り直して、別の実行の書き込みを消さずに通る", async () => {
    const a = join(root, "a");
    await stageArchive({ runDir, outDir: a });
    // 最初の push の前に、別の実行がブランチへ書き込む
    const other = new ArchiveStore({ remote, retryDelayMs: 0, tempRoot: root });
    const other2 = join(root, "o2");
    await mkdir(other2);
    await writeFile(join(other2, "topic.json"), "{}");
    await other.push({ runId: "20261130-ffff0000", dir: other2, fallbackDate: "2026-11-30" });
    // 競合を作る: pre-receive フックで 1 回だけ拒否する
    const hook = join(remote, "hooks", "pre-receive");
    const flag = join(root, "rejected-once");
    await writeFile(
      hook,
      `#!/bin/sh\nif [ ! -f "${flag}" ]; then touch "${flag}"; echo "[rejected] non-fast-forward" >&2; exit 1; fi\n`,
      { mode: 0o755 },
    );
    await store().push({ runId: RUN_ID, dir: a, fallbackDate: "2026-12-01" });
    const files = git("ls-tree", "-r", "--name-only", "archive").trim().split("\n");
    expect(files).toContain("runs/2026-11-30/20261130-ffff0000/topic.json");
    expect(files).toContain(`runs/2026-12-01/${RUN_ID}/topic.json`);
    // フックが 1 回拒否したので、再試行を通ったことになる
    await expect(readFile(flag, "utf8")).resolves.toBe("");
  });

  it("実行の ID の日付が読めないときは、渡された日付を使う", () => {
    expect(archiveRunPath("abc", "2026-12-01")).toBe("runs/2026-12-01/abc");
    expect(archiveRunPath(RUN_ID, "2000-01-01")).toBe(`runs/2026-12-01/${RUN_ID}`);
  });
});

describe("vf archive", () => {
  async function setup() {
    const config = join(root, "videoforge.json");
    await writeFile(config, JSON.stringify({ sources: ["rss"], runsDir: join(root, "runs") }));
    const pushed: string[] = [];
    const logs: string[] = [];
    const base = {
      now: () => NOW,
      log: (m: string) => logs.push(m),
      env: { GITHUB_SHA: "deadbeef" },
      fetch: (async () => new Response('"0.26.2"')) as typeof fetch,
      archive: { push: async (o: { runId: string }) => void pushed.push(o.runId) },
    };
    return { config, pushed, logs, base };
  }

  it("collect --manifest は、manifest と大きさの報告を出す", async () => {
    const t = await setup();
    const out = join(root, "out");
    const code = await main(
      ["archive", "collect", "--run-id", RUN_ID, "--config", t.config, "--out", out, "--manifest"],
      t.base,
    );
    expect(code).toBe(0);
    const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
    expect(manifest.code.sha).toBe("deadbeef");
    expect(manifest.speech.engineVersion).toBe("0.26.2");
    expect(t.logs.join("\n")).toMatch(/合計 .* バイト/);
  });

  it("dry-run では push しない", async () => {
    const t = await setup();
    const out = join(root, "out");
    await stageArchive({ runDir, outDir: out });
    await main(["archive", "push", "--run-id", RUN_ID, "--input", out, "--dry-run"], t.base);
    await main(["archive", "push", "--run-id", RUN_ID, "--input", out], {
      ...t.base,
      env: { DRY_RUN: "true" },
    });
    expect(t.pushed).toEqual([]);
    await main(["archive", "push", "--run-id", RUN_ID, "--input", out], t.base);
    expect(t.pushed).toEqual([RUN_ID]);
  });
});
