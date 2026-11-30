import { Candidate, type TopicDetail } from "../../core/index.js";
import { keyForUrl } from "../keys.js";
import { plainText, toIsoDate } from "../text.js";
import type { Source, SourceContext } from "../types.js";

// Hacker News の公式 API (Firebase)。認証は要らない。
const HN_API = "https://hacker-news.firebaseio.com/v0";
const HN_ITEM_PAGE = "https://news.ycombinator.com/item?id=";
const REQUEST_TIMEOUT_MS = 15_000;

export interface HnSourceOptions {
  /** top stories から取る件数 */
  topStories?: number;
}

interface HnItem {
  id: number;
  type?: string;
  title?: string;
  url?: string;
  text?: string;
  time?: number;
  dead?: boolean;
  deleted?: boolean;
}

function signalOf(ctx: SourceContext): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

async function getJson(ctx: SourceContext, url: string): Promise<unknown> {
  const response = await ctx.fetch(url, { signal: signalOf(ctx) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** HN の項目を `Candidate` にする。消えた・壊れた項目は undefined。 */
export function hnItemToCandidate(item: HnItem | null): Candidate | undefined {
  if (!item || item.dead || item.deleted || item.type !== "story" || !item.title) return undefined;
  // URL がない投稿 (Ask HN など) は HN のページを指す
  const url = item.url ?? `${HN_ITEM_PAGE}${item.id}`;
  let keyed: ReturnType<typeof keyForUrl<"news">>;
  try {
    keyed = keyForUrl(url, "news");
  } catch {
    return undefined;
  }
  const description = item.text ? plainText(item.text) : undefined;
  const publishedAt = toIsoDate(item.time ? new Date(item.time * 1000).toISOString() : undefined);
  const parsed = Candidate.safeParse({
    key: keyed.key,
    kind: keyed.kind,
    sourceId: "hn",
    title: plainText(item.title, 200),
    url,
    ...(description ? { description } : {}),
    ...(publishedAt ? { publishedAt } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

export function createHnSource(options: HnSourceOptions = {}): Source {
  const topStories = options.topStories ?? 30;
  return {
    id: "hn",

    async fetchCandidates(ctx) {
      const ids = await getJson(ctx, `${HN_API}/topstories.json`);
      if (!Array.isArray(ids)) throw new Error("HN の top stories の形が違います");
      const wanted = ids.filter((id): id is number => Number.isInteger(id)).slice(0, topStories);
      const results = await Promise.allSettled(
        wanted.map((id) => getJson(ctx, `${HN_API}/item/${id}.json`)),
      );
      const candidates: Candidate[] = [];
      let skipped = 0;
      for (const result of results) {
        const candidate =
          result.status === "fulfilled"
            ? hnItemToCandidate(result.value as HnItem | null)
            : undefined;
        if (candidate) candidates.push(candidate);
        else skipped += 1;
      }
      if (skipped > 0) ctx.warn(`Hacker News: 取れない・壊れた項目を ${skipped} 件飛ばしました`);
      if (wanted.length > 0 && candidates.length === 0) {
        throw new Error("Hacker News の項目をひとつも取れませんでした");
      }
      const seen = new Set<string>();
      return candidates.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
    },

    // 記事のページの本文は取らない。HN の投稿の本文 (Ask HN など) があればそれを使う
    async fetchDetail(candidate): Promise<TopicDetail> {
      return { excerpt: candidate.description ?? candidate.title };
    },
  };
}
