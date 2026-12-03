import { USER_AGENT } from "../version.js";
import {
  ArticleBodyError,
  MAX_RESPONSE_BYTES,
  readLimitedText,
  signalFor,
  type ArticleBody,
  type ArticleBodyContext,
} from "./body-io.js";
import { fetchPageBody } from "./page/fetch-page.js";

export {
  ArticleBodyError,
  ArticleBodySkipped,
  MAX_RESPONSE_BYTES,
  type ArticleBody,
  type ArticleBodyContext,
} from "./body-io.js";
import { htmlToText, markdownToText } from "./article-text.js";
import { normalizeUrl } from "./keys.js";
import type { FeedsConfig } from "./rss/config.js";
import { parseFeed } from "./rss/parse.js";

/** Qiita の記事 (`https://qiita.com/<user>/items/<id>`) の URL。本文は公式の API v2 で取る。 */
export const QIITA_ITEM = /^https:\/\/qiita\.com\/[^/]+\/items\/([0-9a-f]+)\/?$/;

/**
 * 本文を、先頭から `maxChars` 文字までに切る。段落の境目 (空行) に寄せ、なければ行の境目に寄せる。
 * 境目が上限の半分より手前にしかないときは、境目に寄せず上限で切る。
 * 切った場所がコードの塊の途中なら、塊を閉じる。
 */
export function truncateAtBoundary(text: string, maxChars: number): string {
  const chars = [...text];
  if (chars.length <= maxChars) return text;
  const head = chars.slice(0, maxChars).join("");
  // 上限のすぐ先が境目なら、head 全体がちょうど段落の終わりになる
  const nextIsBreak = chars[maxChars] === "\n";
  const floor = Math.floor(head.length / 2);
  let cut = nextIsBreak ? head.length : head.lastIndexOf("\n\n");
  if (cut < floor) cut = head.lastIndexOf("\n");
  if (cut < floor) cut = head.length;
  let out = head.slice(0, cut).trimEnd();
  if ((out.match(/^```/gm) ?? []).length % 2 === 1) out += "\n```";
  return out;
}

/** Qiita の API v2 の `body` (Markdown) を、そのまま返す。取れなければ例外。 */
export async function fetchQiitaRawBody(
  id: string,
  ctx: Pick<ArticleBodyContext, "fetch" | "timeoutMs" | "signal" | "maxBytes">,
): Promise<string> {
  const response = await ctx.fetch(`https://qiita.com/api/v2/items/${id}`, {
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    signal: signalFor({ maxChars: 0, ...ctx }),
  });
  if (!response.ok)
    throw new ArticleBodyError(`Qiita の API が HTTP ${response.status} を返しました`);
  // JSON として読めないときの例外は、応答の一部を含むことがあるので、理由だけに置き換える
  const raw = await readLimitedText(response, ctx.maxBytes ?? MAX_RESPONSE_BYTES);
  let json: { body?: unknown };
  try {
    json = JSON.parse(raw) as { body?: unknown };
  } catch {
    throw new ArticleBodyError("Qiita の API の応答が JSON ではありません");
  }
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
  const item = parseFeed(await readLimitedText(response, ctx.maxBytes ?? MAX_RESPONSE_BYTES)).find(
    (entry) => {
      if (!entry.link) return false;
      try {
        return normalizeUrl(entry.link) === wanted;
      } catch {
        return false;
      }
    },
  );
  if (!item) throw new ArticleBodyError(`${feed.name} のフィードに、この記事が見つかりません`);
  if (!item.content)
    throw new ArticleBodyError(`${feed.name} のフィードに、この記事の全文がありません`);
  return htmlToText(item.content);
}

/**
 * 題材の記事の本文 (文字だけ) を取る。対象は、全文のあるフィード (GitHub Blog) の記事、Qiita の記事 (API)、
 * 決まりを満たす記事のページ (Zenn やリンク先)。対象でなければ `undefined`。
 * 決まりで取らないときは `ArticleBodySkipped`。取れなかったとき・空のときは `ArticleBodyError`。
 * 上限 (`maxChars`) を超えるときは、捨てずに段落の境目に寄せて上限までで切り、`truncated` を立てる。
 */
export async function fetchArticleBody(
  url: string,
  feeds: () => Promise<FeedsConfig>,
  ctx: ArticleBodyContext,
): Promise<ArticleBody | undefined> {
  const qiitaId = QIITA_ITEM.exec(url)?.[1];
  let text: string | undefined;
  if (qiitaId) {
    text = markdownToText(await fetchQiitaRawBody(qiitaId, ctx));
  } else {
    text = await githubBlogLikeBody(url, await feeds(), ctx);
    // 全文のあるフィードの記事でなければ、記事のページから取る (決まりを満たすときだけ)
    text ??= await fetchPageBody(url, ctx);
  }
  if (text === undefined) return undefined;
  if (!text) throw new ArticleBodyError("本文の文字がありませんでした");
  const originalChars = [...text].length;
  if (originalChars <= ctx.maxChars) return { text, originalChars, truncated: false };
  return { text: truncateAtBoundary(text, ctx.maxChars), originalChars, truncated: true };
}
