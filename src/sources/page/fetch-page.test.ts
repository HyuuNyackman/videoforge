import { describe, expect, it, vi } from "vitest";
import { ArticleBodyError, ArticleBodySkipped, type ArticleBodyContext } from "../body-io.js";
import { USER_AGENT } from "../../version.js";
import { fetchPageBody, pageRoute } from "./fetch-page.js";
import { parsePagePolicy, type PagePolicy } from "./policy.js";

const policy: PagePolicy = parsePagePolicy({
  aiCrawlers: ["GPTBot"],
  contentUsageDenied: ["ai-use"],
  contentSignalDenied: ["ai-input"],
  maxCrawlDelaySec: 10,
  neverFetchHosts: ["github.com", "news.ycombinator.com"],
  denyDomains: ["nytimes.com"],
});

const PAGE = `<!doctype html><html><head><title>t</title>__META__</head><body>
<nav>メニュー</nav><article><h1>見出し</h1><p>${"本文の段落です。".repeat(30)}</p>
<pre><code>npm i</code></pre></article><footer>フッター</footer></body></html>`;

function setup(routes: Record<string, () => Response>, extra: Partial<ArticleBodyContext> = {}) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    void init;
    const handler = routes[String(input)];
    if (!handler) throw new Error("通信なし");
    return handler();
  });
  const sleep = vi.fn(async () => {});
  const ctx: ArticleBodyContext = {
    fetch: fetchMock as unknown as typeof fetch,
    maxChars: 12_000,
    timeoutMs: 1000,
    pagePolicy: async () => policy,
    sleep,
    ...extra,
  };
  return { ctx, fetchMock, sleep };
}
const html = (meta = "", headers: Record<string, string> = {}) =>
  new Response(PAGE.replace("__META__", meta), {
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
const URL_ = "https://zenn.dev/u/articles/a";
const ROBOTS = "https://zenn.dev/robots.txt";
const robots =
  (text: string, status = 200) =>
  () =>
    new Response(text, { status });

async function rule(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return error instanceof ArticleBodySkipped ? error.rule : `error:${String(error)}`;
  }
  return undefined;
}

describe("pageRoute", () => {
  it("取る対象・取らない対象を分ける", () => {
    expect(pageRoute(URL_, policy)).toBe("fetch");
    expect(pageRoute("https://github.com/a/b", policy)).toBe("never");
    expect(pageRoute("https://news.ycombinator.com/item?id=1", policy)).toBe("never");
    expect(pageRoute("https://www.nytimes.com/a", policy)).toBe("deny-domain");
    expect(pageRoute("https://zenn.dev/api/articles", policy)).toBe("internal-api");
    expect(pageRoute("http://127.0.0.1/a", policy)).toBe("host");
    expect(pageRoute("ftp://example.com/a", policy)).toBe("scheme");
  });
});

describe("fetchPageBody", () => {
  it("robots.txt とページを 1 回ずつ取り、本文だけを返す (名乗りを付ける)", async () => {
    const { ctx, fetchMock } = setup({
      [ROBOTS]: robots("User-agent: *\nAllow: /"),
      [URL_]: () => html(),
    });
    const text = await fetchPageBody(URL_, ctx);
    expect(text).toContain("見出し");
    expect(text).toContain("```\nnpm i\n```");
    expect(text).not.toContain("メニュー");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const init = fetchMock.mock.calls[1]![1] as unknown as RequestInit;
    expect((init.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);
  });

  describe("本文を class に sidebar を含む入れ物が包むページ", () => {
    const paragraphs = Array.from(
      { length: 12 },
      (_, i) => `<p>第${i}段落の説明です。${"仕組みと効果を順に述べます。".repeat(8)}</p>`,
    ).join("");
    const related = `<div class="related-posts"><h2>関連</h2><p>${"別の記事の紹介です。".repeat(80)}</p></div>`;
    const sidebar = `<aside class="sidebar"><p>${"広告と購読のご案内です。".repeat(4)}</p></aside>`;
    const wrapped = (wrapperClass: string) =>
      `<!doctype html><html><body><main><article>
<div class="${wrapperClass}"><div class="entry-content"><h1>題</h1>${paragraphs}</div></div>
${related}${sidebar}</article></main></body></html>`;

    async function read(page: string) {
      const { ctx } = setup({
        [ROBOTS]: robots("User-agent: *\nAllow: /"),
        [URL_]: () => new Response(page, { headers: { "content-type": "text/html" } }),
      });
      return (await fetchPageBody(URL_, ctx)) ?? "";
    }

    it("本文を丸ごと捨てず、全体を取る", async () => {
      const text = await read(wrapped("layout-sidebar-right"));
      expect(text).toContain("第0段落");
      expect(text).toContain("第11段落");
      expect([...text].length).toBeGreaterThan(1000);
    });

    it("本文を包まない小さな横の欄は、今までどおり除く", async () => {
      const text = await read(wrapped("layout-wide"));
      expect(text).toContain("第11段落");
      expect(text).not.toContain("広告と購読");
    });
  });

  it("対象外のホストは通信しない", async () => {
    const { ctx, fetchMock } = setup({});
    expect(await fetchPageBody("https://github.com/a/b", ctx)).toBeUndefined();
    expect(await rule(fetchPageBody("https://nytimes.com/a", ctx))).toBe("deny-domain");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("robots.txt が 4 系なら制限なし、5 系なら全部禁止 (1 回だけやり直す)", async () => {
    const ok = setup({ [ROBOTS]: robots("", 404), [URL_]: () => html() });
    expect(await fetchPageBody(URL_, ok.ctx)).toContain("見出し");
    const ng = setup({ [ROBOTS]: robots("", 503), [URL_]: () => html() });
    expect(await rule(fetchPageBody(URL_, ng.ctx))).toBe("robots-unavailable");
    expect(ng.fetchMock).toHaveBeenCalledTimes(2);
  });

  it("robots.txt に届かなければ取らない", async () => {
    const { ctx } = setup({ [URL_]: () => html() });
    expect(await rule(fetchPageBody(URL_, ctx))).toBe("robots-unavailable");
  });

  it("Disallow・AI クローラ・Content-Usage・Content-Signal で取らない (ページは取らない)", async () => {
    for (const [text, expected] of [
      ["User-agent: *\nDisallow: /u/", "robots-disallow"],
      ["User-agent: GPTBot\nDisallow: /", "robots-ai-crawler"],
      ["User-agent: *\nContent-Usage: ai-use=n", "content-usage"],
      ["User-agent: *\nContent-Signal: ai-input=no", "content-signal"],
    ] as const) {
      const { ctx, fetchMock } = setup({ [ROBOTS]: robots(text), [URL_]: () => html() });
      expect(await rule(fetchPageBody(URL_, ctx))).toBe(expected);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("Crawl-delay を守る。長すぎれば取らない", async () => {
    const ok = setup({ [ROBOTS]: robots("User-agent: *\nCrawl-delay: 3"), [URL_]: () => html() });
    await fetchPageBody(URL_, ok.ctx);
    expect(ok.sleep).toHaveBeenCalledWith(3000);
    const long = setup({
      [ROBOTS]: robots("User-agent: *\nCrawl-delay: 60"),
      [URL_]: () => html(),
    });
    expect(await rule(fetchPageBody(URL_, long.ctx))).toBe("crawl-delay");
  });

  it("ヘッダーと meta の意思表示で取らない", async () => {
    const cases: [Response, string][] = [
      [html("", { "x-robots-tag": "noai, noimageai" }), "noai"],
      [html("", { "tdm-reservation": "1" }), "tdm-reservation"],
      [html("", { "content-usage": "ai-use=n" }), "content-usage"],
      [html('<meta name="robots" content="index, noai">'), "noai"],
      [html('<meta name="tdm-reservation" content="1">'), "tdm-reservation"],
    ];
    for (const [response, expected] of cases) {
      const { ctx } = setup({
        [ROBOTS]: robots("User-agent: *\nAllow: /"),
        [URL_]: () => response,
      });
      expect(await rule(fetchPageBody(URL_, ctx))).toBe(expected);
    }
  });

  it("同じホストの転送には決まりを当て、別のホストへは行かない", async () => {
    const redirect = (to: string) => () =>
      new Response(null, { status: 301, headers: { location: to } });
    const r = "User-agent: *\nDisallow: /secret";
    const a = setup({ [ROBOTS]: robots(r), [URL_]: redirect("/secret/x") });
    expect(await rule(fetchPageBody(URL_, a.ctx))).toBe("robots-disallow");
    const b = setup({ [ROBOTS]: robots(r), [URL_]: redirect("https://other.example/a") });
    expect(await rule(fetchPageBody(URL_, b.ctx))).toBe("redirect-offsite");
    const c = setup({
      [ROBOTS]: robots(r),
      [URL_]: redirect("/u/articles/b"),
      "https://zenn.dev/u/articles/b": () => html(),
    });
    expect(await fetchPageBody(URL_, c.ctx)).toContain("見出し");
  });

  it("HTTP エラー・HTML でない応答は、取れなかった (URL は含めない)", async () => {
    const r = robots("User-agent: *\nAllow: /");
    const e404 = setup({ [ROBOTS]: r, [URL_]: () => new Response("x", { status: 404 }) });
    await expect(fetchPageBody(URL_, e404.ctx)).rejects.toThrow(ArticleBodyError);
    const pdf = setup({
      [ROBOTS]: r,
      [URL_]: () => new Response("x", { headers: { "content-type": "application/pdf" } }),
    });
    const error = await fetchPageBody(URL_, pdf.ctx).catch((e: Error) => e);
    expect((error as Error).message).not.toContain("zenn.dev");
  });

  it("ページが 5 系なら 1 回だけやり直す", async () => {
    let calls = 0;
    const { ctx } = setup({
      [ROBOTS]: robots("User-agent: *\nAllow: /"),
      [URL_]: () => (++calls === 1 ? new Response("", { status: 502 }) : html()),
    });
    expect(await fetchPageBody(URL_, ctx)).toContain("見出し");
    expect(calls).toBe(2);
  });

  it("決まり (policy) がなければ取らない", async () => {
    const { ctx } = setup({}, { pagePolicy: undefined });
    expect(await fetchPageBody(URL_, ctx)).toBeUndefined();
  });
});
