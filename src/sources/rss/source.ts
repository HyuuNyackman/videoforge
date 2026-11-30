import { Candidate, type TopicDetail } from "../../core/index.js";
import { keyForUrl } from "../keys.js";
import { plainText, toIsoDate } from "../text.js";
import type { Source, SourceContext } from "../types.js";
import type { FeedConfig, FeedsConfig } from "./config.js";
import { parseFeed, type FeedItem } from "./parse.js";

const REQUEST_TIMEOUT_MS = 15_000;

function withTimeout(ctx: SourceContext): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

/** 項目を `Candidate` にする。必要な値が足りない・形が違うときは undefined。 */
export function itemToCandidate(item: FeedItem, feed: FeedConfig): Candidate | undefined {
  if (!item.title || !item.link) return undefined;
  let keyed: ReturnType<typeof keyForUrl<FeedConfig["kind"]>>;
  try {
    keyed = keyForUrl(item.link, feed.kind);
  } catch {
    return undefined;
  }
  const description = item.summary ? plainText(item.summary) : undefined;
  const parsed = Candidate.safeParse({
    key: keyed.key,
    kind: keyed.kind,
    sourceId: "rss",
    title: plainText(item.title, 200),
    url: item.link,
    ...(description ? { description } : {}),
    ...(toIsoDate(item.published) ? { publishedAt: toIsoDate(item.published) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

// Qiita の記事 (`https://qiita.com/<user>/items/<id>`) だけは公式の API で本文を取れる
const QIITA_ITEM = /^https:\/\/qiita\.com\/[^/]+\/items\/([0-9a-f]+)\/?$/;
const QIITA_EXCERPT_CHARS = 2000;

export interface RssSourceOptions {
  config: FeedsConfig;
}

export function createRssSource({ config }: RssSourceOptions): Source {
  async function fetchFeed(feed: FeedConfig, ctx: SourceContext): Promise<Candidate[]> {
    const response = await ctx.fetch(feed.url, {
      headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
      signal: withTimeout(ctx),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const items = parseFeed(await response.text()).slice(0, config.maxItemsPerFeed);
    const candidates: Candidate[] = [];
    let skipped = 0;
    for (const item of items) {
      const candidate = itemToCandidate(item, feed);
      if (candidate) candidates.push(candidate);
      else skipped += 1;
    }
    if (skipped > 0) ctx.warn(`${feed.name}: 壊れた項目を ${skipped} 件飛ばしました`);
    return candidates;
  }

  return {
    id: "rss",

    async fetchCandidates(ctx) {
      const results = await Promise.allSettled(config.feeds.map((feed) => fetchFeed(feed, ctx)));
      const candidates: Candidate[] = [];
      const errors: unknown[] = [];
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          candidates.push(...result.value);
          return;
        }
        const reason =
          result.reason instanceof Error ? result.reason.message : String(result.reason);
        ctx.warn(`${config.feeds[index]!.name}: フィードを読めませんでした (${reason})`);
        errors.push(result.reason);
      });
      // 一部のフィードの失敗は飛ばす。すべて失敗したときだけ、ソースの失敗として伝える
      if (errors.length === config.feeds.length) {
        throw new AggregateError(errors, "すべての RSS フィードを読めませんでした");
      }
      return dedupeByKey(candidates);
    },

    async fetchDetail(candidate, ctx): Promise<TopicDetail> {
      const qiitaId = QIITA_ITEM.exec(candidate.url)?.[1];
      if (qiitaId) {
        const response = await ctx.fetch(`https://qiita.com/api/v2/items/${qiitaId}`, {
          headers: { accept: "application/json" },
          signal: withTimeout(ctx),
        });
        if (response.ok) {
          const body = (await response.json()) as { body?: unknown };
          if (typeof body.body === "string") {
            return { excerpt: [...body.body].slice(0, QIITA_EXCERPT_CHARS).join("") };
          }
        }
      }
      return { excerpt: candidate.description ?? candidate.title };
    },
  };
}

function dedupeByKey(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return candidates.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
}
