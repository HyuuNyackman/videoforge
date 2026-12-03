import { USER_AGENT } from "../version.js";
import { htmlToText, markdownToText } from "./article-text.js";
import { normalizeUrl } from "./keys.js";
import type { FeedsConfig } from "./rss/config.js";
import { parseFeed } from "./rss/parse.js";

/** Qiita の記事 (`https://qiita.com/<user>/items/<id>`) の URL。本文は公式の API v2 で取る。 */
export const QIITA_ITEM = /^https:\/\/qiita\.com\/[^/]+\/items\/([0-9a-f]+)\/?$/;

/** 本文を取るときの外への出口と上限 */
export interface ArticleBodyContext {
  fetch: typeof fetch;
  /** 本文の長さの上限 (文字数) */
  maxChars: number;
  /** HTTP の呼び出し 1 回の待ちの上限 (ミリ秒) */
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}

/** 本文を取れなかった。メッセージに本文は入れない (理由だけ)。 */
export class ArticleBodyError extends Error {
  override name = "ArticleBodyError";
}

function signalFor(ctx: ArticleBodyContext): AbortSignal {
  const timeout = AbortSignal.timeout(ctx.timeoutMs);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

/** Qiita の API v2 の `body` (Markdown) を、そのまま返す。取れなければ例外。 */
export async function fetchQiitaRawBody(
  id: string,
  ctx: Pick<ArticleBodyContext, "fetch" | "timeoutMs" | "signal">,
): Promise<string> {
  const response = await ctx.fetch(`https://qiita.com/api/v2/items/${id}`, {
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    signal: signalFor({ maxChars: 0, ...ctx }),
  });
  if (!response.ok)
    throw new ArticleBodyError(`Qiita の API が HTTP ${response.status} を返しました`);
  // JSON として読めないときの例外は、応答の一部を含むことがあるので、理由だけに置き換える
  const json = (await response.json().catch(() => {
    throw new ArticleBodyError("Qiita の API の応答が JSON ではありません");
  })) as { body?: unknown };
  if (typeof json.body !== "string")
    throw new ArticleBodyError("Qiita の API の応答に本文がありません");
  return json.body;
}

async function githubBlogLikeBody(
  url: string,
  feeds: FeedsConfig,
  ctx: ArticleBodyContext,
): Promise<string | undefined> {
  const feed = feeds.feeds.find((f) => f.fullText && new RegExp(f.fullText.urlPattern).test(url));
  if (!feed) return undefined;
  const response = await ctx.fetch(feed.url, {
    headers: {
      accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      "user-agent": USER_AGENT,
    },
    signal: signalFor(ctx),
  });
  if (!response.ok)
    throw new ArticleBodyError(`${feed.name} のフィードが HTTP ${response.status} を返しました`);
  const wanted = normalizeUrl(url);
  const item = parseFeed(await response.text()).find((entry) => {
    if (!entry.link) return false;
    try {
      return normalizeUrl(entry.link) === wanted;
    } catch {
      return false;
    }
  });
  if (!item) throw new ArticleBodyError(`${feed.name} のフィードに、この記事が見つかりません`);
  if (!item.content)
    throw new ArticleBodyError(`${feed.name} のフィードに、この記事の全文がありません`);
  return htmlToText(item.content);
}

/**
 * 題材の記事の本文 (文字だけ) を取る。対象は、全文のあるフィード (GitHub Blog) の記事と Qiita の記事だけ。
 * 対象でなければ `undefined`。取れなかったとき・空・上限超えのときは `ArticleBodyError`。
 */
export async function fetchArticleBody(
  url: string,
  feeds: () => Promise<FeedsConfig>,
  ctx: ArticleBodyContext,
): Promise<string | undefined> {
  const qiitaId = QIITA_ITEM.exec(url)?.[1];
  let text: string | undefined;
  if (qiitaId) {
    text = markdownToText(await fetchQiitaRawBody(qiitaId, ctx));
  } else {
    const config = await feeds();
    text = await githubBlogLikeBody(url, config, ctx);
  }
  if (text === undefined) return undefined;
  if (!text) throw new ArticleBodyError("本文の文字がありませんでした");
  const chars = [...text].length;
  if (chars > ctx.maxChars) {
    throw new ArticleBodyError(`本文が長すぎます (${chars} 文字、上限 ${ctx.maxChars} 文字)`);
  }
  return text;
}
