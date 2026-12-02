import { expect, it, vi } from "vitest";
import { createGithubFactsLoader } from "./facts.js";

it("作者の作成日と README を取る (API はモック)", async () => {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === "/users/o") return Response.json({ created_at: "2020-01-01T00:00:00Z" });
    if (url.pathname === "/repos/o/r/readme") return new Response("# hi");
    return new Response("{}", { status: 404 });
  });
  const load = createGithubFactsLoader({
    token: "t",
    ctx: { fetch: fetchMock as unknown as typeof fetch, warn: () => {} },
  });
  expect(await load("github:o/r")).toEqual({
    authorCreatedAt: "2020-01-01T00:00:00Z",
    readme: "# hi",
  });
  expect(calls.sort()).toEqual(["/repos/o/r/readme", "/users/o"]);
});

it("作者が見つからないときは投げる", async () => {
  const load = createGithubFactsLoader({
    token: "t",
    ctx: {
      fetch: (async () => new Response("{}", { status: 404 })) as typeof fetch,
      warn: () => {},
    },
  });
  await expect(load("github:o/r")).rejects.toThrow();
});

it("README を入れ物に残す (本文の取得で使い回すため)", async () => {
  const readmeCache = new Map<string, string | undefined>();
  const load = createGithubFactsLoader({
    token: "t",
    readmeCache,
    ctx: {
      fetch: (async (input: string | URL | Request) =>
        new URL(String(input)).pathname === "/users/o"
          ? Response.json({ created_at: "2020-01-01T00:00:00Z" })
          : new Response("# hi")) as typeof fetch,
      warn: () => {},
    },
  });
  await load("github:o/r");
  expect(readmeCache.get("github:o/r")).toBe("# hi");
});
