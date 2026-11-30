import { PublishError } from "./errors.js";
import { PRIVACY_STATUS, type InsertBody } from "./metadata.js";
import type { FetchFn } from "./oauth.js";

const UPLOAD_ENDPOINT = "https://www.googleapis.com/upload/youtube/v3/videos";
const VIDEOS_ENDPOINT = "https://www.googleapis.com/youtube/v3/videos";

/** 送る前の最後の確認。`private` 以外や `publishAt` があれば、送らずに失敗する。 */
export function assertPrivateBody(body: InsertBody): void {
  const status = body.status as Record<string, unknown>;
  if (status.privacyStatus !== PRIVACY_STATUS || "publishAt" in status) {
    throw new PublishError("invalid-input", "非公開以外の指定は送れません");
  }
}

/** アップロードの途中の状態。 */
export interface UploadSession {
  /** 再開用の URL。ログに出さない */
  url: string;
}

export type SessionStatus =
  | { state: "incomplete"; offset: number }
  | { state: "complete"; videoId: string }
  | { state: "expired" };

export interface VideoStatus {
  privacyStatus: string;
  publishAt?: string | undefined;
  uploadStatus?: string | undefined;
}

export type SleepFn = (ms: number) => Promise<void>;

export interface YouTubeClientOptions {
  accessToken: string;
  fetch?: FetchFn;
  sleep?: SleepFn;
  /** 通信の失敗のあとに、続きを送り直す回数 */
  maxResumes?: number;
}

/**
 * YouTube Data API の小さなクライアント。`fetch` を差し替えられる。
 * エラーの本文には、URL・トークン・ヘッダーを含めない。
 */
export class YouTubeClient {
  private readonly accessToken: string;
  private readonly fetchFn: FetchFn;
  private readonly sleep: SleepFn;
  private readonly maxResumes: number;

  constructor(options: YouTubeClientOptions) {
    this.accessToken = options.accessToken;
    this.fetchFn = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxResumes = options.maxResumes ?? 3;
  }

  private auth(): Record<string, string> {
    return { Authorization: `Bearer ${this.accessToken}` };
  }

  /** 再開可能なアップロードの口を開く。 */
  async startSession(
    body: InsertBody,
    file: { size: number; contentType: string },
  ): Promise<UploadSession> {
    assertPrivateBody(body);
    const response = await this.fetchFn(
      `${UPLOAD_ENDPOINT}?uploadType=resumable&part=snippet,status`,
      {
        method: "POST",
        headers: {
          ...this.auth(),
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(file.size),
          "X-Upload-Content-Type": file.contentType,
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      throw new PublishError("api-error", `アップロードを始められません (HTTP ${response.status})`);
    }
    const location = response.headers.get("Location");
    if (!location) {
      throw new PublishError("api-error", "アップロードの応答に Location がありません");
    }
    return { url: location };
  }

  /** 途中のアップロードがどこまで届いているかを聞く。 */
  async querySession(session: UploadSession, totalSize: number): Promise<SessionStatus> {
    const response = await this.fetchFn(session.url, {
      method: "PUT",
      headers: { "Content-Length": "0", "Content-Range": `bytes */${totalSize}` },
    });
    return this.readSessionResponse(response);
  }

  private async readSessionResponse(response: Response): Promise<SessionStatus> {
    if (response.status === 200 || response.status === 201) {
      const video = (await response.json()) as { id?: string };
      if (!video.id) throw new PublishError("api-error", "完了の応答に動画の ID がありません");
      return { state: "complete", videoId: video.id };
    }
    if (response.status === 308) {
      // Range: bytes=0-N は、先頭から N までが届いている
      const match = /bytes=0-(\d+)/.exec(response.headers.get("Range") ?? "");
      return { state: "incomplete", offset: match ? Number(match[1]) + 1 : 0 };
    }
    if (response.status === 404 || response.status === 410) return { state: "expired" };
    if (response.status >= 500) {
      throw new TransientUploadError(response.status);
    }
    throw new PublishError("api-error", `アップロードが断られました (HTTP ${response.status})`);
  }

  /**
   * 続きから最後まで送る。通信の失敗や 5xx のときは、届いた位置を聞き直して続ける。
   * セッションが切れていたら `expired` を返す (呼び出し側が新しく始める)。
   */
  async sendFile(
    session: UploadSession,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ state: "complete"; videoId: string } | { state: "expired" }> {
    const total = bytes.byteLength;
    let offset = 0;
    let lastError: unknown;
    const ask = async (): Promise<SessionStatus | null> =>
      this.querySession(session, total).catch((error: unknown) => {
        if (error instanceof PublishError) throw error;
        return null;
      });

    const first = await ask();
    if (first?.state === "complete" || first?.state === "expired") return first;
    if (first?.state === "incomplete") offset = first.offset;

    for (let attempt = 0; attempt <= this.maxResumes; attempt += 1) {
      try {
        const chunk = bytes.subarray(offset);
        const response = await this.fetchFn(session.url, {
          method: "PUT",
          headers: {
            "Content-Type": contentType,
            "Content-Length": String(chunk.byteLength),
            "Content-Range": `bytes ${offset}-${total - 1}/${total}`,
          },
          body: chunk,
        });
        const next = await this.readSessionResponse(response);
        if (next.state !== "incomplete") return next;
        offset = next.offset;
        lastError = new TransientUploadError(308);
      } catch (error) {
        if (error instanceof PublishError) throw error;
        lastError = error;
      }
      await this.sleep(2 ** attempt * 1000);
      const status = await ask();
      if (status?.state === "complete" || status?.state === "expired") return status;
      if (status?.state === "incomplete") offset = status.offset;
    }
    throw new PublishError("upload-failed", "アップロードの再開を繰り返しても完了しませんでした", {
      cause: lastError,
    });
  }

  /** 動画の公開の状態を取る。見つからなければ `null`。 */
  async getVideoStatus(videoId: string): Promise<VideoStatus | null> {
    const url = `${VIDEOS_ENDPOINT}?part=status&id=${encodeURIComponent(videoId)}`;
    const response = await this.fetchFn(url, { headers: this.auth() });
    if (!response.ok) {
      throw new PublishError("api-error", `動画の状態を取れません (HTTP ${response.status})`, {
        cause: new HttpStatusError(response.status),
      });
    }
    const body = (await response.json()) as { items?: { status?: VideoStatus }[] };
    const status = body.items?.[0]?.status;
    return status ?? null;
  }
}

class TransientUploadError extends Error {
  override name = "TransientUploadError";
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export class HttpStatusError extends Error {
  override name = "HttpStatusError";
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}
