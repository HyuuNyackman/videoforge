import { QUOTA_EXHAUSTED_ERROR_KIND, QUOTA_EXHAUSTED_MESSAGE } from "../llm/models.js";
import { PublishError } from "../publish/errors.js";
import { credentialsFromEnv, fetchAccessToken } from "../publish/oauth.js";
import { redactCredentials } from "../state/index.js";

export type NotifyKind = "generate-failed" | "quota-exhausted" | "no-generation" | "publish-failed";

export const NOTIFY_KINDS: readonly NotifyKind[] = [
  "generate-failed",
  "quota-exhausted",
  "no-generation",
  "publish-failed",
];

const KIND_TEXT: Record<NotifyKind, string> = {
  "generate-failed": "動画の生成が失敗しました。",
  "quota-exhausted": `動画の生成が止まりました。${QUOTA_EXHAUSTED_MESSAGE}。`,
  "no-generation": "今日の成功した生成がないので、何も投稿していません。",
  "publish-failed": "動画の投稿が失敗しました。",
};

export const GMAIL_SEND_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

/** 通知の環境変数の名前 (Environment `notify` の Secrets) */
export const NOTIFY_ENV_NAMES = [
  "NOTIFY_CLIENT_ID",
  "NOTIFY_CLIENT_SECRET",
  "NOTIFY_REFRESH_TOKEN",
  "NOTIFY_TO",
] as const;

const MAX_FIELD_CHARS = 200;
const MAX_WORKFLOW_CHARS = 40;
const ERROR_KIND_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

export interface NotifyInput {
  kind: NotifyKind;
  /** 通知を出した workflow の名前 (`generate`、`publish`) */
  workflow: string;
  /** 日本時間の日付 `YYYY-MM-DD` */
  date: string;
  runId?: string | undefined;
  /** 失敗した段階 (`prepare`、`produce`、`find`、`publish` など) */
  stage?: string | undefined;
  /** 失敗の種類 (`invalid_grant` など)。API の応答の全文ではなく、短い印だけを渡す */
  errorKind?: string | undefined;
  /** 失敗した実行の画面の URL */
  runUrl?: string | undefined;
}

export interface NotifyMessage {
  subject: string;
  body: string;
}

function clean(value: string | undefined, max = MAX_FIELD_CHARS): string | undefined {
  if (value === undefined || value === "") return undefined;
  return redactCredentials(value)
    .replaceAll(/[\r\n]+/g, " ")
    .slice(0, max);
}

/** 失敗の種類は、英数字と `_.-` だけの短い印のときだけ通す。それ以外は捨てる。 */
function cleanErrorKind(value: string | undefined): string | undefined {
  return value !== undefined && ERROR_KIND_PATTERN.test(value) ? value : undefined;
}

/** メールの件名と本文。秘密の値は入れない。 */
export function buildNotification(input: NotifyInput): NotifyMessage {
  const workflow = clean(input.workflow, MAX_WORKFLOW_CHARS) ?? "unknown";
  const runId = clean(input.runId);
  const stage = clean(input.stage);
  const errorKind = cleanErrorKind(input.errorKind);
  const runUrl = clean(input.runUrl);
  const lines = [KIND_TEXT[input.kind], "", `- workflow: ${workflow}`, `- 日付: ${input.date}`];
  if (runId) lines.push(`- runId: ${runId}`);
  if (stage) lines.push(`- 失敗した段階: ${stage}`);
  if (errorKind) lines.push(`- 失敗の種類: ${errorKind}`);
  if (runUrl) lines.push(`- 実行の画面: ${runUrl}`);
  if (errorKind === "invalid_grant") {
    lines.push(
      "",
      "リフレッシュトークンの取り直しが要ります (`pnpm auth:youtube` で取り、Secrets に登録し直す)。",
    );
  }
  if (errorKind === QUOTA_EXHAUSTED_ERROR_KIND && input.kind !== "quota-exhausted") {
    lines.push("", `${QUOTA_EXHAUSTED_MESSAGE}。`);
  }
  lines.push(
    "",
    "19:00 に間に合わなかったときは、README の「手動で投稿する」の手順で、生成のやり直しか投稿の手動実行をしてください。",
  );
  return {
    subject: `[videoforge] ${workflow} の失敗 (${input.date})`,
    body: lines.join("\n"),
  };
}

/** 1 つの encoded-word (`=?UTF-8?B?...?=`) は 75 字までなので、生のバイト数で 45 までに分ける。 */
function encodeSubject(subject: string): string {
  if (/^[\x20-\x7e]*$/.test(subject)) return subject;
  const words: string[] = [];
  let chunk = "";
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char) > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk !== "") words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

/** RFC 2822 の形のメール (CRLF 区切り)。本文は UTF-8 の base64。 */
export function buildRfc2822(options: { to: string; subject: string; body: string }): string {
  if (/[\r\n<>,;]/.test(options.to)) {
    throw new Error("NOTIFY_TO は 1 つのメールアドレスにしてください");
  }
  const encodedBody = (
    Buffer.from(options.body)
      .toString("base64")
      .match(/.{1,76}/g) ?? []
  ).join("\r\n");
  return [
    `To: ${options.to}`,
    `Subject: ${encodeSubject(options.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
    "",
  ].join("\r\n");
}

export type NotifyResult =
  { action: "sent" } | { action: "skipped"; reason: string } | { action: "failed"; reason: string };

/**
 * Gmail API (`users.messages.send`) で知らせる。環境変数が足りなければ送らずに skipped を返す。
 * 送れなかったとき (トークンの取得・API のエラー) は failed を返す。理由には、応答の本文を入れない。
 */
export async function notifyGmail(
  env: Record<string, string | undefined>,
  input: NotifyInput,
  fetchFn: typeof fetch = fetch,
): Promise<NotifyResult> {
  const missing = NOTIFY_ENV_NAMES.filter((name) => !env[name]);
  if (missing.length > 0) {
    return { action: "skipped", reason: `環境変数がありません: ${missing.join(", ")}` };
  }
  const { subject, body } = buildNotification(input);
  const raw = Buffer.from(buildRfc2822({ to: env.NOTIFY_TO as string, subject, body })).toString(
    "base64url",
  );
  try {
    const accessToken = await fetchAccessToken(credentialsFromEnv(env, "NOTIFY"), fetchFn);
    const response = await fetchFn(GMAIL_SEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });
    if (!response.ok) {
      return {
        action: "failed",
        reason: `Gmail API が HTTP ${response.status} を返しました。gmail.send.self は自分宛てにしか送れません。NOTIFY_TO を確かめてください`,
      };
    }
    return { action: "sent" };
  } catch (error) {
    // PublishError の文面は、エラーの種類の名前だけを含む (トークンは含まない)
    const reason =
      error instanceof PublishError ? error.message : "Gmail API への接続に失敗しました";
    return { action: "failed", reason: `通知を送れませんでした: ${reason}` };
  }
}
