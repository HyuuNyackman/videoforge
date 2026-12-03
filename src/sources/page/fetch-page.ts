import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { APP_NAME, USER_AGENT } from "../../version.js";
import {
  ArticleBodyError,
  ArticleBodySkipped,
  MAX_RESPONSE_BYTES,
  readLimitedText,
  signalFor,
  type ArticleBodyContext,
} from "../body-io.js";
import { htmlToText } from "../article-text.js";
import { hostMatches, type PagePolicy } from "./policy.js";
import { decideRobots, parsePrefs, parseRobots, type Robots } from "./robots.js";

const MAX_REDIRECTS = 2;

/** ページを取る前に決まる、URL だけの判定。取らないときは、決まりの名前。取る対象でなければ "never"。 */
export function pageRoute(rawUrl: string, policy: PagePolicy): "fetch" | "never" | string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return "url";
  }
  const host = url.hostname.toLowerCase();
  if (hostMatches(host, policy.neverFetchHosts)) return "never";
  if (url.protocol !== "https:" && url.protocol !== "http:") return "scheme";
  if (url.username || url.password || url.port) return "url";
  // IP アドレス・内部の名前は取らない
  if (
    !host.includes(".") ||
    /^[\d.]+$/.test(host) ||
    host.includes(":") ||
    host.endsWith(".local")
  ) {
    return "host";
  }
  if (hostMatches(host, policy.denyDomains)) return "deny-domain";
  // サイトの内部の API は使わない
  if (/^\/api(\/|$)/.test(url.pathname)) return "internal-api";
  return "fetch";
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 1 回だけやり直す GET。ネットワークの失敗と 5 系の応答をやり直す。例外のメッセージに URL は入れない。 */
async function getWithRetry(
  ctx: ArticleBodyContext,
  url: string,
  headers: Record<string, string>,
  redirect: "follow" | "manual",
): Promise<Response> {
  let last: Response | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ctx.fetch(url, { headers, redirect, signal: signalFor(ctx) });
      if (response.status < 500) return response;
      await response.body?.cancel().catch(() => {});
      last = response;
    } catch {
      if (ctx.signal?.aborted) throw new ArticleBodyError("中断されました");
    }
  }
  if (last) return last;
  throw new ArticleBodyError("接続できませんでした");
}

async function loadRobots(origin: string, ctx: ArticleBodyContext): Promise<Robots | undefined> {
  const response = await getWithRetry(
    ctx,
    `${origin}/robots.txt`,
    { accept: "text/plain", "user-agent": USER_AGENT },
    "follow",
  ).catch(() => undefined);
  // 取れない・5 系は、全部禁止とみなす
  if (!response || response.status >= 500) throw new ArticleBodySkipped("robots-unavailable");
  // 4 系 (robots.txt がない) は、制限なし
  if (response.status >= 400) return undefined;
  try {
    return parseRobots(await readLimitedText(response, ctx.maxBytes ?? MAX_RESPONSE_BYTES));
  } catch {
    throw new ArticleBodySkipped("robots-unavailable");
  }
}

function checkHeaders(headers: Headers, policy: PagePolicy): void {
  if (/\bnoai\b/i.test(headers.get("x-robots-tag") ?? "")) throw new ArticleBodySkipped("noai");
  if (headers.get("tdm-reservation")?.trim() === "1")
    throw new ArticleBodySkipped("tdm-reservation");
  const usage = parsePrefs(headers.get("content-usage") ?? "");
  if (policy.contentUsageDenied.some((key) => usage.get(key.toLowerCase()) === "n")) {
    throw new ArticleBodySkipped("content-usage");
  }
}

/** HTML の `<meta>` の意思表示を見る。取らないときは例外。 */
interface MetaDocument {
  querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null }>;
}

function checkMeta(document: MetaDocument): void {
  for (const meta of document.querySelectorAll("meta")) {
    const name = (meta.getAttribute("name") ?? "").toLowerCase();
    const content = meta.getAttribute("content") ?? "";
    if (name === "tdm-reservation" && content.trim() === "1") {
      throw new ArticleBodySkipped("tdm-reservation");
    }
    if ((name === "robots" || name === APP_NAME) && /\bnoai\b/i.test(content)) {
      throw new ArticleBodySkipped("noai");
    }
  }
}

/**
 * 記事のページ (HTML) から本文の文字を取る。取るのは robots.txt 1 回とページ 1 回 (同じホスト内の転送は 2 回まで)。
 * 対象外のとき `undefined`。決まりで取らないとき `ArticleBodySkipped`、取れないとき `ArticleBodyError`。
 */
export async function fetchPageBody(
  rawUrl: string,
  ctx: ArticleBodyContext,
): Promise<string | undefined> {
  if (!ctx.pagePolicy) return undefined;
  const policy = await ctx.pagePolicy();
  const route = pageRoute(rawUrl, policy);
  if (route === "never") return undefined;
  if (route !== "fetch") throw new ArticleBodySkipped(route);

  const first = new URL(rawUrl);
  const robots = await loadRobots(first.origin, ctx);
  const decide = (url: URL) =>
    robots
      ? decideRobots(robots, {
          path: `${url.pathname}${url.search}`,
          agent: APP_NAME,
          aiCrawlers: policy.aiCrawlers,
          contentUsageDenied: policy.contentUsageDenied,
          contentSignalDenied: policy.contentSignalDenied,
        })
      : {};
  let decision = decide(first);
  if (decision.deniedBy) throw new ArticleBodySkipped(decision.deniedBy);
  if (decision.crawlDelaySec !== undefined) {
    if (decision.crawlDelaySec > policy.maxCrawlDelaySec)
      throw new ArticleBodySkipped("crawl-delay");
    await (ctx.sleep ?? wait)(decision.crawlDelaySec * 1000);
  }

  let url = first;
  let response: Response;
  for (let hop = 0; ; hop++) {
    response = await getWithRetry(
      ctx,
      url.toString(),
      { accept: "text/html,application/xhtml+xml", "user-agent": USER_AGENT },
      "manual",
    );
    if (response.status < 300 || response.status >= 400) break;
    // 転送は、同じホストの中だけ。転送先のパスにも robots.txt の決まりを当てる
    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location || hop >= MAX_REDIRECTS) throw new ArticleBodyError("転送を追えません");
    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      throw new ArticleBodyError("転送先が読めません");
    }
    if (next.origin !== first.origin) throw new ArticleBodySkipped("redirect-offsite");
    decision = decide(next);
    if (decision.deniedBy) throw new ArticleBodySkipped(decision.deniedBy);
    url = next;
  }
  if (!response.ok) throw new ArticleBodyError(`ページが HTTP ${response.status} を返しました`);
  checkHeaders(response.headers, policy);
  if (!/^(text\/html|application\/xhtml\+xml)/i.test(response.headers.get("content-type") ?? "")) {
    throw new ArticleBodyError("ページが HTML ではありません");
  }
  const html = await readLimitedText(response, ctx.maxBytes ?? MAX_RESPONSE_BYTES);
  const document: unknown = (parseHTML(html) as unknown as { document: unknown }).document;
  checkMeta(document as unknown as MetaDocument);
  const article = new Readability(document as never).parse();
  if (!article?.content) throw new ArticleBodyError("ページから本文を取り出せませんでした");
  return htmlToText(article.content);
}
