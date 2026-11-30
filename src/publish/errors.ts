/** 投稿の失敗の種類。通知の本文を変えるために使う。 */
export type PublishErrorKind =
  /** リフレッシュトークンが無効 (`invalid_grant`)。人が取り直す */
  | "reauth-required"
  /** 上げた動画の公開の状態が `private` ではなかった */
  | "privacy-mismatch"
  /** アップロードが続けられなかった */
  | "upload-failed"
  /** API が拒否した (クォータ・権限・入力の誤りなど) */
  | "api-error"
  /** 入力のファイルや設定が足りない */
  | "invalid-input";

export class PublishError extends Error {
  override name = "PublishError";
  constructor(
    readonly kind: PublishErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** 種類ごとの、通知に書く一文。 */
export const NOTIFICATION_TEXT: Record<PublishErrorKind, string> = {
  "reauth-required":
    "リフレッシュトークンの取り直しが要ります (scripts/auth/ の道具で取り、Secrets に登録し直す)",
  "privacy-mismatch": "上げた動画が非公開になっていません。YouTube Studio で確認してください",
  "upload-failed": "アップロードが完了しませんでした。同じ実行 ID で publish をやり直せます",
  "api-error": "YouTube Data API がリクエストを断りました",
  "invalid-input": "投稿に必要な入力が足りません",
};

/** 通知用の `[種類] 説明: 詳細` の形にする。 */
export function formatPublishError(error: PublishError): string {
  return `[${error.kind}] ${NOTIFICATION_TEXT[error.kind]}: ${error.message}`;
}
