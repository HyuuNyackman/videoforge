import type { SourceContext } from "../types.js";

const API = "https://api.github.com";
const API_VERSION = "2022-11-28";
const REQUEST_TIMEOUT_MS = 20_000;

/** API の上限に達した。`resetAt` は上限が戻る時刻 (分かれば)。 */
export class GithubRateLimitError extends Error {
  override name = "GithubRateLimitError";
  constructor(
    message: string,
    readonly resetAt?: Date,
  ) {
    super(message);
  }
}

export class GithubHttpError extends Error {
  override name = "GithubHttpError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface GithubClientOptions {
  /** 読むだけの権限のトークン。なければ未認証 (上限が低い) */
  token?: string | undefined;
  ctx: SourceContext;
}

export interface GithubClient {
  json(path: string, params?: Record<string, string>): Promise<unknown>;
  /** README などの本文 (raw)。404 のときは undefined */
  raw(path: string): Promise<string | undefined>;
}

export function createGithubClient({ token, ctx }: GithubClientOptions): GithubClient {
  if (!token) {
    ctx.warn("GITHUB_TOKEN がないため、未認証で GitHub API を呼びます (1 時間 60 回まで)");
  }

  async function request(path: string, accept: string, params?: Record<string, string>) {
    const url = new URL(path, API);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await ctx.fetch(url.toString(), {
      headers: {
        Accept: accept,
        "X-GitHub-Api-Version": API_VERSION,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout,
    });
    if (response.ok) return response;
    if (response.status === 404) return undefined;
    throwForStatus(response, path);
  }

  return {
    async json(path, params) {
      const response = await request(path, "application/vnd.github+json", params);
      if (!response) throw new GithubHttpError(404, `GitHub API: ${path} が見つかりません`);
      return response.json();
    },
    async raw(path) {
      const response = await request(path, "application/vnd.github.raw+json");
      return response?.text();
    },
  };
}

function throwForStatus(response: Response, path: string): never {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const retryAfter = response.headers.get("retry-after");
  const limited =
    response.status === 429 ||
    (response.status === 403 && (remaining === "0" || retryAfter !== null));
  if (limited) {
    const reset = Number(response.headers.get("x-ratelimit-reset"));
    const resetAt =
      retryAfter !== null && Number.isFinite(Number(retryAfter))
        ? new Date(Date.now() + Number(retryAfter) * 1000)
        : Number.isFinite(reset) && reset > 0
          ? new Date(reset * 1000)
          : undefined;
    throw new GithubRateLimitError(
      `GitHub API の上限に達しました (HTTP ${response.status}、${path})` +
        (resetAt ? `。${resetAt.toISOString()} 以降に再実行してください` : ""),
      resetAt,
    );
  }
  throw new GithubHttpError(
    response.status,
    `GitHub API が HTTP ${response.status} を返しました (${path})`,
  );
}
