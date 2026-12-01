import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { VideoFormat } from "./metadata.js";

/** 形式ごとの投稿の記録。 */
export const UploadEntry = z.object({
  /** 上がった動画の ID。あれば、その形式は上げ終わっている */
  videoId: z.string().min(1).optional(),
  /** 再開用のアップロードの URL。上げ終わったら消す */
  sessionUrl: z.string().min(1).optional(),
  uploadedAt: z.iso.datetime({ offset: true }).optional(),
  /** 上げた直後に取り直した公開の状態 */
  verifiedPrivacy: z.string().optional(),
  /** 作られなかったため上げなかったときの理由 (動画の ID はない) */
  skippedReason: z.string().min(1).optional(),
});
export type UploadEntry = z.infer<typeof UploadEntry>;

/** `upload.json`: 実行ごと・形式ごとの動画の ID。 */
export const UploadRecord = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1),
  uploads: z.partialRecord(z.enum(["landscape", "shorts"]), UploadEntry),
});
export type UploadRecord = z.infer<typeof UploadRecord>;

export const UPLOAD_FILE = "upload.json";
export const UPLOAD_DRY_RUN_FILE = "upload.dry-run.json";

export function newUploadRecord(runId: string): UploadRecord {
  return { schemaVersion: 1, runId, uploads: {} };
}

export async function readUploadRecord(runDir: string): Promise<UploadRecord | null> {
  try {
    const text = await readFile(join(runDir, UPLOAD_FILE), "utf8");
    return UploadRecord.parse(JSON.parse(text));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** 書いてから置き換える。途中で落ちても、半端なファイルが残らない。 */
export async function writeUploadRecord(
  runDir: string,
  record: UploadRecord,
  file: string = UPLOAD_FILE,
): Promise<void> {
  const path = join(runDir, file);
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify(record, null, 2)}\n`);
  await rename(temp, path);
}

/**
 * 二重に上げないための、重なりの判定の単位。
 * 実行の ID と形式。実行の ID は「日付 (日本時間) + 題材のキー」から決まるので、
 * 同じ日に同じ題材でやり直したときも同じ判定になる。判定の単位を変えるときは、
 * `createUploadGuard` に渡す関数を差し替える。
 */
export type DedupeKey = (runId: string, format: VideoFormat) => string;
export const defaultDedupeKey: DedupeKey = (runId, format) => `${runId}:${format}`;

/** state の投稿の履歴の 1 件 (`src/state` の `HistoryEntry` の、ここで使う部分)。 */
export interface PublishedHistoryEntry {
  runId: string;
  videoIds?: { landscape?: string | undefined; shorts?: string | undefined } | undefined;
}

export interface UploadGuard {
  /** すでに上げた動画の ID。なければ `undefined` */
  existingVideoId(runId: string, format: VideoFormat): string | undefined;
}

/**
 * `upload.json` と state の履歴から、上げ済みかを調べる。
 * 同じ判定の単位 (`dedupeKey`) になる記録があれば、上げ済みとする。
 */
export function createUploadGuard(options: {
  record: UploadRecord | null;
  history?: readonly PublishedHistoryEntry[];
  dedupeKey?: DedupeKey;
}): UploadGuard {
  const key = options.dedupeKey ?? defaultDedupeKey;
  const known = new Map<string, string>();
  const formats: VideoFormat[] = ["landscape", "shorts"];
  for (const entry of options.history ?? []) {
    for (const format of formats) {
      const id = entry.videoIds?.[format];
      if (id) known.set(key(entry.runId, format), id);
    }
  }
  if (options.record) {
    for (const format of formats) {
      const id = options.record.uploads[format]?.videoId;
      if (id) known.set(key(options.record.runId, format), id);
    }
  }
  return {
    existingVideoId: (runId, format) => known.get(key(runId, format)),
  };
}
