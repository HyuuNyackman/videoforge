import { redactCredentials } from "../state/index.js";
import type { GitHubApi } from "./github.js";

export const NOTIFY_LABEL = "pipeline-failure";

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

const MAX_DETAIL_CHARS = 500;

export interface NotifyInput {
  kind: NotifyKind;
  /** 日本時間の日付 `YYYY-MM-DD` */
  date: string;
  /** 失敗した実行の URL */
  runUrl?: string | undefined;
  /** 短い補足。長いものは切る。URL の認証情報は伏せる */
  detail?: string | undefined;
}

/** 同じ日の通知は、種類によらず 1 つの Issue にまとめる。題名がその印。 */
export function notificationTitle(date: string): string {
  return `パイプラインの失敗 (${date})`;
}

function section(input: NotifyInput): string {
  const lines = [`**${KIND_TEXT[input.kind]}**`];
  if (input.runUrl) lines.push(`- 実行: ${input.runUrl}`);
  if (input.detail) {
    const detail = redactCredentials(input.detail).slice(0, MAX_DETAIL_CHARS);
    lines.push(`- 補足: ${detail}`);
    if (detail.includes("invalid_grant")) {
      lines.push(
        "- リフレッシュトークンの取り直しが要ります (`pnpm auth:youtube` で取り、Secrets に登録し直す)",
      );
    }
  }
  return lines.join("\n");
}

/** Issue の題名と本文。手動で投稿する手順への案内を、毎回つける。 */
export function buildNotification(input: NotifyInput): { title: string; body: string } {
  return {
    title: notificationTitle(input.date),
    body: [
      section(input),
      "",
      "19:00 に間に合わなかったときは、README の「手動で投稿する」の手順で、生成のやり直しか投稿の手動実行をしてください。",
    ].join("\n"),
  };
}

export interface NotifyResult {
  action: "created" | "commented";
  number: number;
}

/**
 * GitHub の Issue で知らせる。同じ日の Issue (題名が同じもの。閉じていても) があれば、
 * 新しく作らずコメントを足す。
 */
export async function notifyIssue(
  api: Pick<GitHubApi, "listIssues" | "createIssue" | "commentIssue">,
  input: NotifyInput,
): Promise<NotifyResult> {
  const { title, body } = buildNotification(input);
  const existing = (await api.listIssues(NOTIFY_LABEL)).find(
    (issue) => issue.pull_request === undefined && issue.title === title,
  );
  if (existing) {
    await api.commentIssue(existing.number, body);
    return { action: "commented", number: existing.number };
  }
  const created = await api.createIssue({ title, body, labels: [NOTIFY_LABEL] });
  return { action: "created", number: created.number };
}
