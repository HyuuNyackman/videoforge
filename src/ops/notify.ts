import { redactCredentials } from "../state/index.js";

export type NotifyKind = "generate-failed" | "no-generation" | "publish-failed";

export const NOTIFY_KINDS: readonly NotifyKind[] = [
  "generate-failed",
  "no-generation",
  "publish-failed",
];

const KIND_TEXT: Record<NotifyKind, string> = {
  "generate-failed": "動画の生成が失敗しました。",
  "no-generation": "今日の成功した生成がないので、何も投稿していません。",
  "publish-failed": "動画の投稿が失敗しました。",
};

const MAX_FIELD_CHARS = 200;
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

export interface NotifyPayload {
  kind: NotifyKind;
  workflow: string;
  date: string;
  runId?: string;
  stage?: string;
  errorKind?: string;
  runUrl?: string;
  subject: string;
  message: string;
}

function clean(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  return redactCredentials(value)
    .replaceAll(/[\r\n]+/g, " ")
    .slice(0, MAX_FIELD_CHARS);
}

/** 失敗の種類は、英数字と `_.-` だけの短い印のときだけ通す。それ以外は捨てる。 */
function cleanErrorKind(value: string | undefined): string | undefined {
  return value !== undefined && ERROR_KIND_PATTERN.test(value) ? value : undefined;
}

/** Webhook に送る内容。トークンはここに入れない (送るときに足す)。 */
export function buildNotification(input: NotifyInput): NotifyPayload {
  const runId = clean(input.runId);
  const stage = clean(input.stage);
  const errorKind = cleanErrorKind(input.errorKind);
  const runUrl = clean(input.runUrl);
  const lines = [
    KIND_TEXT[input.kind],
    "",
    `- workflow: ${input.workflow}`,
    `- 日付: ${input.date}`,
  ];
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
  lines.push(
    "",
    "19:00 に間に合わなかったときは、README の「手動で投稿する」の手順で、生成のやり直しか投稿の手動実行をしてください。",
  );
  return {
    kind: input.kind,
    workflow: input.workflow,
    date: input.date,
    ...(runId ? { runId } : {}),
    ...(stage ? { stage } : {}),
    ...(errorKind ? { errorKind } : {}),
    ...(runUrl ? { runUrl } : {}),
    subject: `${input.workflow} の失敗 (${input.date})`,
    message: lines.join("\n"),
  };
}

export type NotifyResult = { action: "sent" } | { action: "skipped"; reason: string };

/**
 * Webhook に POST して知らせる。URL か合言葉がなければ、送らずに警告だけを返す
 * (通知の失敗で job を落とさない)。送れなかったときは例外にする。
 */
export async function notifyWebhook(
  config: { url: string | undefined; token: string | undefined },
  input: NotifyInput,
  fetchFn: typeof fetch = fetch,
): Promise<NotifyResult> {
  if (!config.url || !config.token) {
    return { action: "skipped", reason: "NOTIFY_WEBHOOK_URL か NOTIFY_TOKEN がありません" };
  }
  const payload = { ...buildNotification(input), token: config.token };
  // Apps Script は 302 でリダイレクトして結果を返すので、追従する
  const response = await fetchFn(config.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "follow",
  });
  // 応答の本文は秘密を含みうるので、ステータスだけを文面に出す
  if (!response.ok) throw new Error(`通知の Webhook が ${response.status} を返しました`);
  return { action: "sent" };
}
