import { describe, expect, it, vi } from "vitest";
import { ArticleBodyError, fetchArticleBody } from "./article.js";
import { parseFeedsConfig } from "./rss/config.js";
import { USER_AGENT } from "../version.js";

const feeds = parseFeedsConfig({
  feeds: [
    {
      id: "gh",
      name: "GitHub Blog",
      url: "https://github.blog/feed/",
      kind: "news",
      fullText: { urlPattern: "^https://github\\.blog/(?!changelog/)" },
    },
    { id: "zenn", name: "Zenn", url: "https://zenn.dev/feed" },
  ],
});

const BLOG_FEED = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>別の記事</title><link>https://github.blog/news-insights/other/</link>
<content:encoded><![CDATA[<p>別</p>]]></content:encoded></item>
<item><title>記事</title><link>https://github.blog/ai-and-ml/post/</link>
<description><![CDATA[<p>要約</p>]]></description>
<content:encoded><![CDATA[<p>全文の<b>段落</b>です。</p><script>x()</script><pre><code>npm i &amp;&amp; run</code></pre>]]></content:encoded></item>
<item><title>空</title><link>https://github.blog/empty/</link><description>要約だけ</description></item>
</channel></rss>`;

function ctxWith(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  maxChars = 12_000,
) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    handler(String(input), init),
  );
  return {
    fetchMock,
    ctx: { fetch: fetchMock as unknown as typeof fetch, maxChars, timeoutMs: 1000 },
  };
}
const getFeeds = async () => feeds;

describe("fetchArticleBody: GitHub Blog (RSS の全文)", () => {
  it("content:encoded の全文から文字だけを取り出し、User-Agent を付ける", async () => {
    const { ctx, fetchMock } = ctxWith(() => new Response(BLOG_FEED));
    const text = await fetchArticleBody("https://github.blog/ai-and-ml/post/", getFeeds, ctx);
    expect(text).toBe("全文の段落です。\n\n```\nnpm i && run\n```");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]![1];
    expect((init?.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
  });

  it("全文のない項目・フィードにない記事は、取れなかったとして例外にする", async () => {
    const { ctx } = ctxWith(() => new Response(BLOG_FEED));
    await expect(fetchArticleBody("https://github.blog/empty/", getFeeds, ctx)).rejects.toThrow(
      /全文がありません/,
    );
    await expect(fetchArticleBody("https://github.blog/gone/", getFeeds, ctx)).rejects.toThrow(
      /見つかりません/,
    );
  });

  it("対象でない記事 (changelog・Zenn・はてな先) は、取りに行かない", async () => {
    const { ctx, fetchMock } = ctxWith(() => new Response(BLOG_FEED));
    for (const url of [
      "https://github.blog/changelog/2026-12-01-x/",
      "https://zenn.dev/a/articles/x",
      "https://example.com/post",
    ]) {
      expect(await fetchArticleBody(url, getFeeds, ctx)).toBeUndefined();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("フィードが HTTP エラーなら例外", async () => {
    const { ctx } = ctxWith(() => new Response("", { status: 503 }));
    await expect(
      fetchArticleBody("https://github.blog/ai-and-ml/post/", getFeeds, ctx),
    ).rejects.toThrow("HTTP 503");
  });
});

describe("fetchArticleBody: Qiita (API v2 の body)", () => {
  const url = "https://qiita.com/user/items/0123abcd";
  const apiBody = JSON.stringify({
    body: "## 見出し\n![図](https://x/a.png)\n本文です。\n```js\nlet a = 1;\n```",
  });

  it("公式の API の body から文字だけを取り出す (ページの HTML は取らない)", async () => {
    const { ctx, fetchMock } = ctxWith(() => new Response(apiBody));
    const text = await fetchArticleBody(url, getFeeds, ctx);
    expect(text).toBe("見出し\n\n本文です。\n```\nlet a = 1;\n```");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://qiita.com/api/v2/items/0123abcd");
    const init = fetchMock.mock.calls[0]![1];
    expect((init?.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
  });

  it("HTTP エラー・本文のない応答・JSON でない応答は、本文を含まない理由の例外", async () => {
    for (const [res, pattern] of [
      [new Response("", { status: 404 }), /HTTP 404/],
      [new Response("{}"), /本文がありません/],
      [new Response("<html>秘密の本文</html>"), /JSON ではありません/],
    ] as const) {
      const { ctx } = ctxWith(() => res.clone());
      const error = await fetchArticleBody(url, getFeeds, ctx).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ArticleBodyError);
      expect((error as Error).message).toMatch(pattern);
      expect((error as Error).message).not.toContain("秘密の本文");
    }
  });
});

describe("長さの上限", () => {
  const url = "https://qiita.com/user/items/0123abcd";
  const body = (n: number) => new Response(JSON.stringify({ body: "あ".repeat(n) }));

  it("上限ちょうどは通り、超えたら例外 (本文は切って使わない)", async () => {
    expect(await fetchArticleBody(url, getFeeds, ctxWith(() => body(100), 100).ctx)).toHaveLength(
      100,
    );
    const error = await fetchArticleBody(url, getFeeds, ctxWith(() => body(101), 100).ctx).catch(
      (e: unknown) => e,
    );
    expect((error as Error).message).toBe("本文が長すぎます (101 文字、上限 100 文字)");
  });
});
