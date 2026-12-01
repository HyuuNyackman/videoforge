import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

/**
 * `shorts-status.json`: Shorts を作ったか、作らなかったか (その理由)。
 * 投稿の段階が、`shorts.mp4` がない理由を知るために読む。
 */
export const ShortsStatus = z.discriminatedUnion("status", [
  z.object({ schemaVersion: z.literal(1), status: z.literal("made") }),
  z.object({ schemaVersion: z.literal(1), status: z.literal("not-requested") }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal("skipped"),
    reason: z.string().min(1),
  }),
]);
export type ShortsStatus = z.infer<typeof ShortsStatus>;

export const SHORTS_STATUS_FILE = "shorts-status.json";

/** 読む。ファイルがなければ `null`。壊れていればエラー。 */
export async function readShortsStatus(runDir: string): Promise<ShortsStatus | null> {
  let text: string;
  try {
    text = await readFile(join(runDir, SHORTS_STATUS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return ShortsStatus.parse(JSON.parse(text));
}
