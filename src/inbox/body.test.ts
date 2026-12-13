import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadMemoBody, memoBodyText } from "./body.js";

async function inbox() {
  const dir = await mkdtemp(join(tmpdir(), "vf-body-"));
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "a.md"),
    "---\ntags: [private]\n---\n# A の題\n試した記録 A\nhttps://github.com/Acme/Widget\n",
  );
  await writeFile(join(dir, "b.md"), "# B の題\n試した記録 B\nhttps://example.com/post#x\n");
  return dir;
}

describe("memoBodyText", () => {
  it("frontmatter を除く", () => {
    expect(memoBodyText("---\na: 1\n---\n本文\n")).toBe("本文");
    expect(memoBodyText("﻿本文\r\n続き")).toBe("本文\n続き");
  });
});

describe("loadMemoBody", () => {
  it("題材のキーに合う URL のメモの本文を返す", async () => {
    const dir = await inbox();
    const github = await loadMemoBody({ dir, topicKey: "github:acme/widget" });
    expect(github).toContain("試した記録 A");
    expect(github).not.toContain("private");
    const page = await loadMemoBody({ dir, topicKey: "https://example.com/post" });
    expect(page).toContain("試した記録 B");
  });

  it("note を指定すると、そのメモだけを見る", async () => {
    const dir = await inbox();
    expect(await loadMemoBody({ dir, topicKey: "github:acme/widget", note: "b.md" })).toBe(
      undefined,
    );
    expect(await loadMemoBody({ dir, topicKey: "github:acme/widget", note: "a.md" })).toContain(
      "記録 A",
    );
  });

  it("合うメモがなければ undefined", async () => {
    const dir = await inbox();
    expect(await loadMemoBody({ dir, topicKey: "github:none/none" })).toBeUndefined();
  });
});
