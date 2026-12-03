import { readFile } from "node:fs/promises";
import { z } from "zod";

export const FeedConfig = z.strictObject({
  /** `Candidate` の説明や警告に出す短い id */
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.url(),
  /** GitHub のリポジトリを指さない項目の種類 */
  kind: z.enum(["article", "news", "product"]).default("article"),
  /**
   * フィードに全文 (`content:encoded`) がある記事のとき、台本の材料にその本文を使う。
   * `urlPattern` に合う URL の記事だけが対象 (正規表現)。
   */
  fullText: z
    .strictObject({
      urlPattern: z.string().refine((p) => {
        try {
          new RegExp(p);
          return true;
        } catch {
          return false;
        }
      }, "正規表現として読めません"),
    })
    .optional(),
});
export type FeedConfig = z.infer<typeof FeedConfig>;

export const FeedsConfig = z.strictObject({
  feeds: z.array(FeedConfig).min(1),
  /** 1 つのフィードから取る項目の上限 */
  maxItemsPerFeed: z.number().int().positive().default(30),
  hn: z
    .strictObject({
      /** Hacker News の top stories から取る件数 */
      topStories: z.number().int().positive().max(100).default(30),
    })
    .prefault({}),
});
export type FeedsConfig = z.infer<typeof FeedsConfig>;

export function parseFeedsConfig(raw: unknown): FeedsConfig {
  return FeedsConfig.parse(raw);
}

export async function loadFeedsConfig(path: string): Promise<FeedsConfig> {
  return parseFeedsConfig(JSON.parse(await readFile(path, "utf8")));
}
