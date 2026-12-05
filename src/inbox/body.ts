import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { keyForUrl } from "../sources/keys.js";
import { noteId, parseNote } from "./note.js";

/** メモの本文から、frontmatter を除いた文章を返す。前後の空白は削る。 */
export function memoBodyText(text: string): string {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (body.startsWith("---\n")) {
    const end = body.indexOf("\n---", 4);
    if (end >= 0) body = body.slice(body.indexOf("\n", end + 1) + 1 || body.length);
  }
  return body.trim();
}

/**
 * 選んだ題材 (`topicKey`) の URL を含む、vault の Inbox のメモの本文を読む。ディスクにも記録にも残さず、
 * 呼ぶ側が台本を作る間だけ持つ。`note` があれば、そのメモだけを見る。見つからなければ undefined。
 * 題・ファイル名・本文は、エラーにも出さない。
 */
export async function loadMemoBody(options: {
  dir: string;
  topicKey: string;
  note?: string | undefined;
}): Promise<string | undefined> {
  const wantedId = options.note === undefined ? undefined : noteId(options.note);
  const names = (await readdir(options.dir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    if (wantedId !== undefined && noteId(name) !== wantedId) continue;
    let text: string;
    try {
      text = await readFile(join(options.dir, name), "utf8");
    } catch {
      continue;
    }
    const note = parseNote(name, text);
    if (!note) continue;
    if (note.urls.some((url) => keyForUrl(url, "article").key === options.topicKey)) {
      return memoBodyText(text) || undefined;
    }
  }
  return undefined;
}
