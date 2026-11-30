// YouTube のリフレッシュトークンを手元で一度だけ取る道具。
//
//   pnpm auth:youtube                 同意の手順を確かめる (トークンは捨てる)
//   pnpm auth:youtube --register      取ったトークンを GitHub の Secrets に登録する
//
// トークンは、画面・ログ・ファイルのどれにも出さない。`--register` のときだけ、
// `gh secret set` の標準入力へ渡す。必要な環境変数: YOUTUBE_CLIENT_ID、YOUTUBE_CLIENT_SECRET
// (デスクトップアプリの OAuth クライアント)。同意はテスト用のチャンネルのアカウントで行う。
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { parseArgs } from "node:util";
import {
  SCOPE_READONLY,
  SCOPE_UPLOAD,
  buildAuthUrl,
  createPkce,
  exchangeCode,
} from "../../src/publish/oauth.js";

const SECRET_NAME = "YOUTUBE_REFRESH_TOKEN";
const TIMEOUT_MS = 5 * 60 * 1000;

const { values } = parseArgs({
  options: {
    register: { type: "boolean", default: false },
    repo: { type: "string" },
    environment: { type: "string", default: "youtube" },
    // アップロードのあとに動画の状態を読むためのスコープも求める
    "with-readonly": { type: "boolean", default: false },
  },
});

const clientId = process.env.YOUTUBE_CLIENT_ID;
const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("YOUTUBE_CLIENT_ID と YOUTUBE_CLIENT_SECRET を環境変数 (.env) に入れてください");
  process.exit(1);
}

const oauthClientId: string = clientId;
const { verifier, challenge } = createPkce();
const state = randomBytes(16).toString("hex");

/** ループバックで待ち、同意の後に戻ってきた code を返す。 */
function waitForCode(): Promise<{ code: string; redirectUri: string; authUrl: string }> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    const timer = setTimeout(() => {
      server.close();
      reject(new Error("5 分以内に同意が終わりませんでした"));
    }, TIMEOUT_MS);
    server.on("request", (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const code = url.searchParams.get("code");
      const ok = url.searchParams.get("state") === state && code !== null;
      res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(
        ok ? "完了しました。このタブを閉じてターミナルに戻ってください。" : "不正な応答です。",
      );
      if (!ok && url.pathname !== "/") return; // favicon などは無視する
      clearTimeout(timer);
      server.close();
      if (ok) resolve({ code, redirectUri, authUrl });
      else reject(new Error("同意の応答が正しくありません (state の不一致、または code なし)"));
    });
    let redirectUri = "";
    let authUrl = "";
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      redirectUri = `http://127.0.0.1:${port}`;
      authUrl = buildAuthUrl({
        clientId: oauthClientId,
        redirectUri,
        challenge,
        state,
        scopes: values["with-readonly"] ? [SCOPE_UPLOAD, SCOPE_READONLY] : [SCOPE_UPLOAD],
      });
      console.log(
        "次の URL をブラウザで開き、テスト用のチャンネルのアカウントで同意してください:\n",
      );
      console.log(authUrl);
      console.log("\n同意を待っています (5 分)...");
    });
  });
}

/** `gh secret set` を動かし、トークンを標準入力へ渡す。 */
function registerSecret(token: string): Promise<void> {
  const args = ["secret", "set", SECRET_NAME, "--env", values.environment ?? "youtube"];
  if (values.repo) args.push("--repo", values.repo);
  return new Promise((resolve, reject) => {
    const child = spawn("gh", args, { stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`gh secret set が失敗しました (終了コード ${code})`)),
    );
    child.stdin.end(token);
  });
}

try {
  const { code, redirectUri } = await waitForCode();
  const token = await exchangeCode({ clientId, clientSecret, code, verifier, redirectUri });
  if (values.register) {
    await registerSecret(token);
    console.log(
      `\nSecrets に ${SECRET_NAME} を登録しました (Environment: ${values.environment})。`,
    );
  } else {
    console.log("\nリフレッシュトークンを取れました。トークンは表示しません。");
    console.log("登録するには、同じ手順を --register を付けて動かしてください:");
    console.log(
      `  pnpm auth:youtube --register [--repo <owner>/<repo>] [--environment ${values.environment}]`,
    );
    console.log("(内部では `gh secret set` の標準入力にトークンを渡します)");
  }
} catch (error) {
  // エラーの本文にトークンや code は含まれない (oauth.ts がエラーの種類だけを書く)
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
