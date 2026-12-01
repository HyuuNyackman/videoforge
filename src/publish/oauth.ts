import { createHash, randomBytes } from "node:crypto";
import { PublishError } from "./errors.js";

export const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

/** 動画のアップロードに要るスコープ。 */
export const SCOPE_UPLOAD = "https://www.googleapis.com/auth/youtube.upload";
/** アップロードの後に動画の状態を読むためのスコープ (任意。付けるかは持ち主が決める)。 */
export const SCOPE_READONLY = "https://www.googleapis.com/auth/youtube.readonly";

/** 失敗の通知のメールを送るためのスコープ (トークンを取ったアカウント自身の宛てに送るだけ)。 */
export const SCOPE_GMAIL_SEND_SELF = "https://www.googleapis.com/auth/gmail.send.self";

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface RefreshCredentials extends OAuthClient {
  refreshToken: string;
}

export type FetchFn = typeof fetch;

/**
 * 環境変数から資格情報を読む。足りなければ、足りない名前だけを書いて失敗する。
 * 名前は `<prefix>_CLIENT_ID`、`<prefix>_CLIENT_SECRET`、`<prefix>_REFRESH_TOKEN`
 * (既定は YOUTUBE。メールの通知は NOTIFY で、別のトークンを使う)。
 */
export function credentialsFromEnv(
  env: Record<string, string | undefined>,
  prefix = "YOUTUBE",
): RefreshCredentials {
  const idName = `${prefix}_CLIENT_ID`;
  const secretName = `${prefix}_CLIENT_SECRET`;
  const tokenName = `${prefix}_REFRESH_TOKEN`;
  const missing = [idName, secretName, tokenName].filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new PublishError("invalid-input", `環境変数がありません: ${missing.join(", ")}`);
  }
  return {
    clientId: env[idName] as string,
    clientSecret: env[secretName] as string,
    refreshToken: env[tokenName] as string,
  };
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

/**
 * トークンのエンドポイントへ送る。
 * `invalid_grant` は、トークンの取り直しが要る失敗 (`reauth-required`) にする。
 * エラーの本文には、トークンやコードを含めない (エラーの種類の名前だけを書く)。
 */
async function postToken(params: Record<string, string>, fetchFn: FetchFn): Promise<TokenResponse> {
  const response = await fetchFn(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  let body: TokenResponse = {};
  try {
    body = (await response.json()) as TokenResponse;
  } catch {
    // JSON でない本文は、ステータスだけで扱う
  }
  if (!response.ok) {
    if (body.error === "invalid_grant") {
      throw new PublishError(
        "reauth-required",
        "トークンのエンドポイントが invalid_grant を返しました",
      );
    }
    throw new PublishError(
      "api-error",
      `トークンの取得に失敗しました (HTTP ${response.status}, ${body.error ?? "不明"})`,
    );
  }
  return body;
}

/** リフレッシュトークンからアクセストークンを取る。 */
export async function fetchAccessToken(
  credentials: RefreshCredentials,
  fetchFn: FetchFn = fetch,
): Promise<string> {
  const body = await postToken(
    {
      grant_type: "refresh_token",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
    },
    fetchFn,
  );
  if (!body.access_token) {
    throw new PublishError("api-error", "トークンの応答に access_token がありません");
  }
  return body.access_token;
}

/** PKCE の code_verifier と、その S256 の code_challenge。 */
export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/** 同意の画面の URL (ループバックのリダイレクト + PKCE)。 */
export function buildAuthUrl(options: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  scopes: readonly string[];
}): string {
  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    scope: options.scopes.join(" "),
    state: options.state,
    code_challenge: options.challenge,
    code_challenge_method: "S256",
    // リフレッシュトークンを確実に返してもらう
    access_type: "offline",
    prompt: "consent",
  }).toString();
  return url.toString();
}

/** 同意で得た code をリフレッシュトークンに替える。値は返すだけで、出力しない。 */
export async function exchangeCode(
  options: OAuthClient & { code: string; verifier: string; redirectUri: string },
  fetchFn: FetchFn = fetch,
): Promise<string> {
  const body = await postToken(
    {
      grant_type: "authorization_code",
      client_id: options.clientId,
      client_secret: options.clientSecret,
      code: options.code,
      code_verifier: options.verifier,
      redirect_uri: options.redirectUri,
    },
    fetchFn,
  );
  if (!body.refresh_token) {
    throw new PublishError(
      "api-error",
      "応答にリフレッシュトークンがありません (同意の画面をやり直してください)",
    );
  }
  return body.refresh_token;
}
