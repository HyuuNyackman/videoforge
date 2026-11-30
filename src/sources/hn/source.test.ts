import { describe, expect, it, vi } from "vitest";
import type { SourceContext } from "../types.js";
import { createHnSource } from "./source.js";

const API = "https://hacker-news.firebaseio.com/v0";

function makeCtx(items: Record<number, unknown>, top: number[]) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url === `${API}/topstories.json`) return Response.json(top);
    const id = /item\/(\d+)\.json$/.exec(url)?.[1];
    if (id && Number(id) in items) {
      const value = items[Number(id)];
      return value instanceof Response ? value : Response.json(value);
    }
    throw new Error(`mock にない URL: ${url}`);
  });
  const warn = vi.fn();
  const ctx: SourceContext = { fetch: fetchMock as unknown as typeof fetch, warn };
  return { ctx, fetchMock, warn };
}

describe("createHnSource", () => {
  it("top stories から Candidate を作り、GitHub の URL は github: のキーになる", async () => {
    const { ctx } = makeCtx(
      {
        1: {
          id: 1,
          type: "story",
          title: "Show HN: Foo",
          url: "https://github.com/Foo/Bar",
          time: 1795000000,
        },
        2: {
          id: 2,
          type: "story",
          title: "A post",
          url: "https://example.com/post/?utm_source=hn",
        },
        3: { id: 3, type: "story", title: "Ask HN: Q?", text: "<p>Body &amp; more</p>" },
      },
      [1, 2, 3],
    );
    const candidates = await createHnSource().fetchCandidates(ctx);
    expect(candidates).toEqual([
      expect.objectContaining({
        key: "github:foo/bar",
        kind: "repo",
        sourceId: "hn",
        url: "https://github.com/Foo/Bar",
        publishedAt: new Date(1795000000 * 1000).toISOString(),
      }),
      expect.objectContaining({ key: "https://example.com/post", kind: "news" }),
      expect.objectContaining({
        key: "https://news.ycombinator.com/item?id=3",
        description: "Body & more",
      }),
    ]);
  });

  it("topStories の件数だけ取る", async () => {
    const { ctx, fetchMock } = makeCtx(
      { 1: { id: 1, type: "story", title: "a", url: "https://a.example/" } },
      [1, 2, 3],
    );
    await createHnSource({ topStories: 1 }).fetchCandidates(ctx);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("壊れた・消えた・取れない項目を飛ばし、ほかは残る", async () => {
    const { ctx, warn } = makeCtx(
      {
        1: { id: 1, type: "story", title: "ok", url: "https://ok.example/" },
        2: null,
        3: { id: 3, type: "story", title: "dead", url: "https://d.example/", dead: true },
        4: { id: 4, type: "job", title: "job", url: "https://j.example/" },
        5: { id: 5, type: "story", title: "bad", url: "nope" },
        6: new Response("", { status: 500 }),
      },
      [1, 2, 3, 4, 5, 6],
    );
    const candidates = await createHnSource().fetchCandidates(ctx);
    expect(candidates.map((c) => c.title)).toEqual(["ok"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("5 件"));
  });

  it("fetchDetail はネットワークに出ない", async () => {
    const { ctx, fetchMock } = makeCtx({}, []);
    const detail = await createHnSource().fetchDetail(
      { key: "k", kind: "news", sourceId: "hn", title: "t", url: "https://e.example/" },
      ctx,
    );
    expect(detail.excerpt).toBe("t");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
