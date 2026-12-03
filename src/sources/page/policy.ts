import { readFile } from "node:fs/promises";
import { z } from "zod";

/**
 * `config/article-page.json`: 記事のページ (HTML) を取るときの決まり。
 * 一覧の内容は 2026-12-03 に確かめた。サイトの方針は変わるので、見直す。
 */
export const PagePolicy = z.strictObject({
  /** robots.txt でこの名前のグループが記事の URL を禁じていれば取らない */
  aiCrawlers: z.array(z.string().min(1)),
  /** `Content-Usage` でこの項目が `n` なら取らない */
  contentUsageDenied: z.array(z.string().min(1)),
  /** `Content-Signal` でこの項目が `no` なら取らない */
  contentSignalDenied: z.array(z.string().min(1)),
  /** `Crawl-delay` がこの秒数を超えるサイトは取らない */
  maxCrawlDelaySec: z.number().nonnegative(),
  /** ページを取らないホスト (サブドメインも含む)。別の取り方があるか、取らない決まりのもの */
  neverFetchHosts: z.array(z.string().min(1)),
  /** 規約で AI への利用を禁じる例が多い、報道のサイトなどのドメイン (サブドメインも含む) */
  denyDomains: z.array(z.string().min(1)),
});
export type PagePolicy = z.infer<typeof PagePolicy>;

export const DEFAULT_PAGE_POLICY_PATH = "config/article-page.json";

export function parsePagePolicy(raw: unknown): PagePolicy {
  return PagePolicy.parse(raw);
}

export async function loadPagePolicy(path: string): Promise<PagePolicy> {
  return parsePagePolicy(JSON.parse(await readFile(path, "utf8")));
}

/** ホストが、一覧のドメインそのもの、またはそのサブドメインか。 */
export function hostMatches(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase();
  return domains.some((d) => {
    const domain = d.toLowerCase();
    return h === domain || h.endsWith(`.${domain}`);
  });
}
