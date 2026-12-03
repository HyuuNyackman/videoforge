import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noteId, parseNote, scanInbox } from "./note.js";

const MEMO = `---
created: 2026-12-01
source: https://example.com/frontmatter-only
tags: [dummy]
---
# ダミーの調べもの

ひみつの考察です。これは読み取らない文です。
- https://github.com/acme/widget
- 参考: [記事](https://example.com/post?id=1#top). あとで読む。
- https://example.com/post?id=1
- https://user:pass@example.com/secret
- ftp://example.com/file
\`\`\`
# コードの中の見出し
\`\`\`
`;

describe("parseNote", () => {
  it("題 (最初の # 見出し) と、本文中の URL だけを取り出す", () => {
    const note = parseNote("調べもの.md", MEMO)!;
    expect(note.title).toBe("ダミーの調べもの");
    // frontmatter の URL・認証情報つき・http(s) でないものは入らず、重複は 1 つ
    expect(note.urls).toEqual(["https://github.com/acme/widget", "https://example.com/post?id=1"]);
    // 本文のほかの文は、持たない
    expect(JSON.stringify(note)).not.toContain("ひみつの考察");
    expect(note.id).toBe(noteId("調べもの.md"));
  });

  it("見出しがなければファイル名、URL がなければ飛ばす", () => {
    expect(parseNote("題名.md", "https://example.com/a")?.title).toBe("題名");
    expect(parseNote("a.md", "# 題\n本文だけ")).toBeUndefined();
  });

  it("同じファイル名は同じ id になる", () => {
    expect(noteId("a.md")).toBe(noteId("a.md"));
    expect(noteId("a.md")).not.toBe(noteId("b.md"));
  });
});

describe("scanInbox", () => {
  it("一時ディレクトリのダミーのメモを読み、数を数える", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-inbox-"));
    await writeFile(join(dir, "a.md"), MEMO);
    await writeFile(join(dir, "b.md"), "# URL なし\n本文");
    await writeFile(join(dir, "c.txt"), "https://example.com/ignored");
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub", "d.md"), "https://example.com/nested");
    const scan = await scanInbox(dir);
    expect(scan).toMatchObject({ total: 2, withoutUrl: 1, unreadable: 0 });
    expect(scan.notes).toHaveLength(1);
  });
});
