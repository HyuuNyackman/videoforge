import { readFile } from "node:fs/promises";
import { z } from "zod";

export const SearchConfig = z.strictObject({
  /** ログと警告に出す短い id */
  id: z.string().min(1),
  /** 検索の条件。`{daysAgo:N}` は N 日前の日付 (UTC、`YYYY-MM-DD`) に置き換える */
  query: z.string().min(1),
  sort: z.enum(["stars", "updated", "forks", "help-wanted-issues"]).default("stars"),
  /** 1 回で取る件数 (API の上限は 100) */
  perPage: z.number().int().positive().max(100).default(100),
});
export type SearchConfig = z.infer<typeof SearchConfig>;

export const GithubConfig = z.strictObject({
  searches: z.array(SearchConfig).min(1),
  /** 前日の記録にあり、今日の検索から外れたリポジトリを取り直す上限 */
  backfillLimit: z.number().int().nonnegative().default(100),
  /** 候補に付ける README の最大の文字数 */
  maxReadmeChars: z.number().int().positive().default(6000),
  /** 台本の材料に付ける、最新のリリースの注記の最大の文字数 */
  maxReleaseChars: z.number().int().positive().default(3000),
  /** 台本の材料に付ける、主な言語の数 */
  maxLanguages: z.number().int().positive().default(5),
  /** 台本の材料に付ける、最上位の項目の名前の数 */
  maxTopLevelEntries: z.number().int().positive().default(40),
});
export type GithubConfig = z.infer<typeof GithubConfig>;

export function parseGithubConfig(raw: unknown): GithubConfig {
  return GithubConfig.parse(raw);
}

export async function loadGithubConfig(path: string): Promise<GithubConfig> {
  return parseGithubConfig(JSON.parse(await readFile(path, "utf8")));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 検索の条件の `{daysAgo:N}` を日付に置き換える。 */
export function expandQuery(query: string, now: Date): string {
  return query.replace(/\{daysAgo:(\d+)\}/g, (_, days: string) =>
    new Date(now.getTime() - Number(days) * DAY_MS).toISOString().slice(0, 10),
  );
}
