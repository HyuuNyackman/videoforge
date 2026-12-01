import { z } from "zod";

/** `YYYY-MM-DD` (UTC)。ファイル名と履歴の日付に使う。 */
export const DateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD の形で書いてください");

/**
 * 題材の状態。generate で選んだ時点で `selected`、動画を 1 本上げるたびに
 * `uploaded` (上げ済み。`videoIds` つき)、publish の記録の段階で `published` にする。
 */
export const TopicStatus = z.enum(["selected", "uploaded", "published"]);
export type TopicStatus = z.infer<typeof TopicStatus>;

/** 投稿した動画の ID。形式ごとに持つ。 */
export const VideoIds = z.strictObject({
  landscape: z.string().min(1).optional(),
  shorts: z.string().min(1).optional(),
});
export type VideoIds = z.infer<typeof VideoIds>;

/** `history.json` の 1 件。同じ実行 (`runId`) の同じ題材 (`key`) は 1 件にまとめる。 */
export const HistoryEntry = z.strictObject({
  /** 題材のキー (`github:<owner>/<repo>` など) */
  key: z.string().min(1),
  status: TopicStatus,
  /** 最後に状態を変えた日 */
  date: DateString,
  runId: z.string().min(1),
  videoIds: VideoIds.optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

export const History = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.array(HistoryEntry),
});

/** `stars/YYYY-MM-DD.json`: 追う対象のリポジトリの星の数 (キーは `github:<owner>/<repo>`)。 */
export const StarsSnapshot = z.strictObject({
  schemaVersion: z.literal(1),
  date: DateString,
  stars: z.record(z.string().min(1), z.number().int().nonnegative()),
});
export type StarsSnapshot = z.infer<typeof StarsSnapshot>;

/** `state` ブランチの中身。 */
export interface StateData {
  history: HistoryEntry[];
  /** 日付の昇順 */
  snapshots: StarsSnapshot[];
}

export const HISTORY_FILE = "history.json";
export const STARS_DIR = "stars";
