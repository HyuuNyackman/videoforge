import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { DateString } from "../state/schema.js";
import { decryptText, EncryptedFile, encryptText, InboxCryptoError } from "./crypto.js";
import type { Note } from "./note.js";

/** `state` ブランチの中の、暗号化した待ち行列のパス */
export const QUEUE_FILE = "inbox/queue.enc.json";

export const InboxItem = z.strictObject({
  id: z.string().min(1),
  title: z.string(),
  urls: z.array(z.url()).min(1),
  addedAt: DateString,
  /** 使った日。使ったメモは二度は選ばない */
  usedAt: DateString.optional(),
  /** 使ったときに選ばれた題材のキー */
  usedKey: z.string().min(1).optional(),
});
export type InboxItem = z.infer<typeof InboxItem>;

export const InboxQueue = z.strictObject({
  schemaVersion: z.literal(1),
  items: z.array(InboxItem),
});
export type InboxQueue = z.infer<typeof InboxQueue>;

export const emptyQueue = (): InboxQueue => ({ schemaVersion: 1, items: [] });

/** 同じ id のメモは足さない。足した数を返す。 */
export function addNotes(queue: InboxQueue, notes: readonly Note[], today: string): number {
  const known = new Set(queue.items.map((item) => item.id));
  let added = 0;
  for (const note of notes) {
    if (known.has(note.id)) continue;
    known.add(note.id);
    queue.items.push({ id: note.id, title: note.title, urls: note.urls, addedAt: today });
    added += 1;
  }
  return added;
}

/** まだ使っていないメモを、足した順に。 */
export function unusedItems(queue: InboxQueue): InboxItem[] {
  return queue.items
    .filter((item) => !item.usedAt)
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
}

/** 題材のキー (URL) を持つ、まだ使っていないメモを使った印にする。 */
export function markUsed(
  queue: InboxQueue,
  ids: readonly string[],
  key: string,
  today: string,
): number {
  let marked = 0;
  for (const item of queue.items) {
    if (!item.usedAt && ids.includes(item.id)) {
      item.usedAt = today;
      item.usedKey = key;
      marked += 1;
    }
  }
  return marked;
}

/** 孤立ブランチの読み書き (`GitBranch` のうち使うところ) */
export interface BranchLike {
  read<T>(fn: (dir: string) => Promise<T>): Promise<T>;
  update(mutate: (dir: string) => Promise<void>, message: string): Promise<void>;
}

async function readQueue(dir: string, key: Buffer): Promise<InboxQueue> {
  let text: string;
  try {
    text = await readFile(join(dir, QUEUE_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyQueue();
    throw error;
  }
  try {
    const file = EncryptedFile.parse(JSON.parse(text));
    return InboxQueue.parse(JSON.parse(decryptText(key, file)));
  } catch (error) {
    if (error instanceof InboxCryptoError) throw error;
    // 中身を含みうる Zod や JSON の例外は、理由だけにする
    throw new InboxCryptoError("待ち行列を読めません (形が違います)");
  }
}

/** 暗号化した待ち行列を、`state` ブランチに置く。ログと例外に、メモの題・URL は出さない。 */
export class InboxStore {
  readonly #branch: BranchLike;
  readonly #key: Buffer;

  constructor(branch: BranchLike, key: Buffer) {
    this.#branch = branch;
    this.#key = key;
  }

  async read(): Promise<InboxQueue> {
    return this.#branch.read((dir) => readQueue(dir, this.#key));
  }

  /**
   * 読み、`mutate` で書き換え、暗号化して push する。`mutate` が false を返したら書かない。
   * 競合すると取り直して `mutate` をやり直すので、外の状態を変えない形で書く。
   */
  async update(mutate: (queue: InboxQueue) => boolean): Promise<void> {
    await this.#branch.update(async (dir) => {
      const queue = await readQueue(dir, this.#key);
      if (!mutate(queue)) return;
      const path = join(dir, QUEUE_FILE);
      await mkdir(dirname(path), { recursive: true });
      const encrypted = encryptText(this.#key, JSON.stringify(InboxQueue.parse(queue)));
      await writeFile(path, `${JSON.stringify(encrypted, null, 2)}\n`);
    }, "chore: 待ち行列を更新");
  }
}
