import { describe, expect, it, vi } from "vitest";
import { PublishError, formatPublishError } from "./errors.js";
import {
  buildAuthUrl,
  createPkce,
  credentialsFromEnv,
  exchangeCode,
  fetchAccessToken,
} from "./oauth.js";

const credentials = {
  clientId: "id",
  clientSecret: "secret",
  refreshToken: "refresh-secret-value",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("fetchAccessToken", () => {
  it("アクセストークンを返す", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(200, { access_token: "at" }));
    expect(await fetchAccessToken(credentials, fetchFn as never)).toBe("at");
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(String(init.body)).toContain("grant_type=refresh_token");
  });

  it("invalid_grant は「トークンの取り直しが要る」種類にする", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(400, { error: "invalid_grant", error_description: "Token has been expired" }),
    );
    const error = await fetchAccessToken(credentials, fetchFn as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PublishError);
    expect((error as PublishError).kind).toBe("reauth-required");
    expect(formatPublishError(error as PublishError)).toContain("取り直し");
    // 通知の本文にトークンは入らない
    expect(formatPublishError(error as PublishError)).not.toContain("refresh-secret-value");
  });

  it("それ以外の失敗は api-error で、本文にトークンを含めない", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(401, { error: "invalid_client" }));
    const error = (await fetchAccessToken(credentials, fetchFn as never).catch(
      (e: unknown) => e,
    )) as PublishError;
    expect(error.kind).toBe("api-error");
    expect(error.message).not.toContain("secret");
  });
});

describe("credentialsFromEnv", () => {
  it("足りない名前を挙げる (値は書かない)", () => {
    expect(() => credentialsFromEnv({ YOUTUBE_CLIENT_ID: "x" })).toThrow(
      /YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN/,
    );
  });
});

describe("PKCE と同意の URL", () => {
  it("S256 の challenge は verifier のハッシュ", async () => {
    const { verifier, challenge } = createPkce();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    expect(challenge).toBe(Buffer.from(digest).toString("base64url"));
  });

  it("URL に PKCE・offline・スコープが入る", () => {
    const url = new URL(
      buildAuthUrl({
        clientId: "id",
        redirectUri: "http://127.0.0.1:1234",
        challenge: "c",
        state: "s",
        scopes: ["scope-a"],
      }),
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe("scope-a");
  });
});

describe("exchangeCode", () => {
  it("リフレッシュトークンを返す。ないときは失敗する", async () => {
    const options = {
      clientId: "i",
      clientSecret: "s",
      code: "c",
      verifier: "v",
      redirectUri: "r",
    };
    expect(
      await exchangeCode(options, (async () =>
        jsonResponse(200, { refresh_token: "rt" })) as never),
    ).toBe("rt");
    await expect(
      exchangeCode(options, (async () => jsonResponse(200, { access_token: "a" })) as never),
    ).rejects.toThrow(/リフレッシュトークン/);
  });
});
