import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

/** 1 つのメモから取り出すもの。本文のほかの文は、読んでも持たない。 */
export interface Note {
  /** ファイル名のハッシュ。同じメモを足し直さないための印 */
  id: string;
  /** 題 (`# 見出し`。なければファイル名) */
  title: string;
  /** 本文中の URL (重複なし、出てきた順) */
  urls: string[];
}

const MAX_TITLE_CHARS = 200;
export const MAX_URLS_PER_NOTE = 5;

/** ファイル名から、メモの id を作る。 */
export function noteId(fileName: string): string {
  return createHash("sha256").update(fileName.normalize("NFC")).digest("hex").slice(0, 16);
}

const URL_PATTERN = /https?:\/\/[^\s<>()[\]"'`]+/g;

/** メモの文章から URL だけを取り出す。認証情報つきの URL と、http(s) でないものは除く。 */
export function extractUrls(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0].replace(/[.,;:!?*_~]+$/, "");
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      continue;
    }
    url.hash = "";
    const text = url.toString();
    if (!found.includes(text)) found.push(text);
  }
  return found.slice(0, MAX_URLS_PER_NOTE);
}

/**
 * メモ (Markdown) から、題と URL を取り出す。URL がなければ undefined。
 * frontmatter は読み飛ばし、題は最初の `# 見出し` (コードの塊の外) だけを使う。
 */
export function parseNote(fileName: string, text: string): Note | undefined {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (body.startsWith("---\n")) {
    const end = body.indexOf("\n---", 4);
    if (end >= 0) body = body.slice(body.indexOf("\n", end + 1) + 1 || body.length);
  }
  const urls = extractUrls(body);
  if (urls.length === 0) return undefined;
  let heading: string | undefined;
  let inFence = false;
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    else if (!inFence) {
      const match = /^#\s+(.+?)\s*#*\s*$/.exec(line);
      if (match) {
        heading = match[1];
        break;
      }
    }
  }
  const title = [...(heading ?? basename(fileName, extname(fileName)))]
    .slice(0, MAX_TITLE_CHARS)
    .join("");
  return { id: noteId(fileName), title, urls };
}

export interface InboxScan {
  notes: Note[];
  /** 読んだ `.md` の数 */
  total: number;
  /** URL がなくて飛ばした数 */
  withoutUrl: number;
  /** 読めなくて飛ばした数 */
  unreadable: number;
}

/**
 * Inbox のディレクトリ (サブディレクトリは見ない) の `.md` を読む。
 * 題・ファイル名・URL は、エラーにも数の報告にも出さない (数だけ返す)。
 */
export async function scanInbox(dir: string): Promise<InboxScan> {
  const names = (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
    .map((entry) => entry.name)
    .sort();
  const scan: InboxScan = { notes: [], total: names.length, withoutUrl: 0, unreadable: 0 };
  for (const name of names) {
    let text: string;
    try {
      text = await readFile(join(dir, name), "utf8");
    } catch {
      scan.unreadable += 1;
      continue;
    }
    const note = parseNote(name, text);
    if (note) scan.notes.push(note);
    else scan.withoutUrl += 1;
  }
  return scan;
}
