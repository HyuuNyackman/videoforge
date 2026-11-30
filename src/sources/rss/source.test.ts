import { describe, expect, it, vi } from "vitest";
import { Candidate } from "../../core/index.js";
import type { SourceContext } from "../types.js";
import { parseFeedsConfig } from "./config.js";
import { parseFeed } from "./parse.js";
import { createRssSource } from "./source.js";

const RSS2 = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Zenn</title>
  <item><title>Rust &amp; Go の話</title><link>https://zenn.dev/a/articles/x1?utm_source=feed</link>
    <description><![CDATA[<p>本文の<b>要約</b>です</p>]]></description><pubDate>Mon, 30 Nov 2026 01:00:00 GMT</pubDate></item>
  <item><title>リポジトリの紹介</title><link>https://github.com/Foo/Bar</link><description>desc</description></item>
  <item><title></title><link>https://zenn.dev/a/articles/no-title</link></item>
  <item><title>リンクがない</title></item>
  <item><title>壊れた URL</title><link>not-a-url</link></item>
  <item><title>重複</title><link>https://zenn.dev/a/articles/x1</link></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Qiita</title>
  <entry><title type="html">Atom の記事</title>
    <link rel="alternate" type="text/html" href="https://qiita.com/u/items/0123abcd"/>
    <link rel="self" href="https://qiita.com/api/self"/>
    <published>2026-11-29T10:00:00+09:00</published><content type="html">&lt;p&gt;内容&lt;/p&gt;</content></entry>
</feed>`;

const RDF = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel rdf:about="https://b.hatena.ne.jp/hotentry/it"><title>はてブ</title></channel>
<item rdf:about="https://example.com/h1"><title>&#x306F;&#x3066;&#x306A;</title><link>https://example.com/h1</link>
<description>要約</description><dc:date>2026-11-30T08:00:00+09:00</dc:date></item>
</rdf:RDF>`;

const config = parseFeedsConfig({
  feeds: [
    { id: "zenn", name: "Zenn", url: "https://zenn.dev/feed" },
    { id: "qiita", name: "Qiita", url: "https://qiita.com/feed.atom" },
    { id: "hatena", name: "はてな", url: "https://b.hatena.ne.jp/it.rss" },
    { id: "gh", name: "GitHub Blog", url: "https://github.blog/feed/", kind: "news" },
  ],
});

function makeCtx(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const handler = routes[String(input)];
    if (!handler) throw new Error(`mock にない URL: ${String(input)}`);
    return handler();
  });
  const warn = vi.fn();
  const ctx: SourceContext = { fetch: fetchMock as unknown as typeof fetch, warn };
  return { ctx, fetchMock, warn };
}

const xml = (body: string) => () => new Response(body, { status: 200 });

describe("parseFeed", () => {
  it("RSS 2.0・Atom・RSS 1.0 を同じ形にする", () => {
    expect(parseFeed(RSS2)[0]).toMatchObject({
      title: "Rust & Go の話",
      link: "https://zenn.dev/a/articles/x1?utm_source=feed",
    });
    expect(parseFeed(ATOM)[0]).toMatchObject({
      title: "Atom の記事",
      link: "https://qiita.com/u/items/0123abcd",
      published: "2026-11-29T10:00:00+09:00",
    });
    expect(parseFeed(RDF)[0]).toMatchObject({ title: "はてな", link: "https://example.com/h1" });
  });
  it("フィードでないものは例外", () => {
    expect(() => parseFeed("<html></html>")).toThrow();
  });
});

describe("createRssSource", () => {
  const source = createRssSource({ config });

  it("fixture から Candidate を作り、壊れた項目を飛ばして残りは残す", async () => {
    const { ctx, warn } = makeCtx({
      "https://zenn.dev/feed": xml(RSS2),
      "https://qiita.com/feed.atom": xml(ATOM),
      "https://b.hatena.ne.jp/it.rss": xml(RDF),
      "https://github.blog/feed/": xml("<rss><channel></channel></rss>"),
    });
    const candidates = await source.fetchCandidates(ctx);

    expect(candidates.every((c) => Candidate.safeParse(c).success)).toBe(true);
    expect(candidates.map((c) => c.key)).toEqual([
      "https://zenn.dev/a/articles/x1",
      "github:foo/bar",
      "https://qiita.com/u/items/0123abcd",
      "https://example.com/h1",
    ]);
    expect(candidates[0]).toMatchObject({
      kind: "article",
      sourceId: "rss",
      title: "Rust & Go の話",
      description: "本文の 要約 です",
      publishedAt: "2026-11-30T01:00:00.000Z",
    });
    expect(candidates[1]).toMatchObject({ kind: "repo" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("3 件飛ばしました"));
  });

  it("1 つのフィードが失敗しても、ほかのフィードは残る", async () => {
    const { ctx, warn } = makeCtx({
      "https://zenn.dev/feed": () => new Response("err", { status: 503 }),
      "https://qiita.com/feed.atom": xml(ATOM),
      "https://b.hatena.ne.jp/it.rss": xml("<html>壊れた</html>"),
      "https://github.blog/feed/": xml(RDF),
    });
    const candidates = await source.fetchCandidates(ctx);
    expect(candidates).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("すべて失敗したら例外", async () => {
    const { ctx } = makeCtx({
      "https://zenn.dev/feed": () => new Response("", { status: 500 }),
      "https://qiita.com/feed.atom": () => new Response("", { status: 500 }),
      "https://b.hatena.ne.jp/it.rss": () => new Response("", { status: 500 }),
      "https://github.blog/feed/": () => new Response("", { status: 500 }),
    });
    await expect(source.fetchCandidates(ctx)).rejects.toThrow("すべての RSS フィード");
  });

  it("maxItemsPerFeed で件数を絞る", async () => {
    const small = createRssSource({
      config: { ...config, maxItemsPerFeed: 1, feeds: [config.feeds[0]!] },
    });
    const { ctx } = makeCtx({ "https://zenn.dev/feed": xml(RSS2) });
    expect(await small.fetchCandidates(ctx)).toHaveLength(1);
  });

  describe("fetchDetail", () => {
    const base = { key: "k", kind: "article", sourceId: "rss", title: "t" } as const;

    it("Qiita の記事は公式の API の本文を使う", async () => {
      const { ctx, fetchMock } = makeCtx({
        "https://qiita.com/api/v2/items/0123abcd": () => Response.json({ body: "# 見出し\n本文" }),
      });
      const detail = await source.fetchDetail(
        { ...base, url: "https://qiita.com/u/items/0123abcd" },
        ctx,
      );
      expect(detail.excerpt).toBe("# 見出し\n本文");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("それ以外は記事のページを取らず、RSS の要約を使う", async () => {
      const { ctx, fetchMock } = makeCtx({});
      const detail = await source.fetchDetail(
        { ...base, url: "https://zenn.dev/a/articles/x1", description: "要約" },
        ctx,
      );
      expect(detail.excerpt).toBe("要約");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("Qiita の API が失敗したら RSS の要約に戻る", async () => {
      const { ctx } = makeCtx({
        "https://qiita.com/api/v2/items/0123abcd": () => new Response("", { status: 429 }),
      });
      const detail = await source.fetchDetail(
        { ...base, url: "https://qiita.com/u/items/0123abcd", description: "要約" },
        ctx,
      );
      expect(detail.excerpt).toBe("要約");
    });
  });
});
