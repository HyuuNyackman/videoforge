import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { PublishError } from "./errors.js";
import {
  buildInsertBody,
  PRIVACY_STATUS,
  type InsertBody,
  type PublishPlan,
  type VideoFormat,
} from "./metadata.js";
import {
  createUploadGuard,
  newUploadRecord,
  writeUploadRecord,
  type DedupeKey,
  type PublishedHistoryEntry,
  type UploadRecord,
} from "./record.js";
import { HttpStatusError, type YouTubeClient } from "./youtube.js";

const VIDEO_CONTENT_TYPE = "video/mp4";
/** dry-run で、まだ上がっていない本編の動画の代わりに概要欄へ入れる文字。 */
export const DRY_RUN_LANDSCAPE_ID = "(本編の動画の ID)";

/** `not-made`: 生成が作らなかった (`reason` に理由) ので、上げなかった */
export type UploadAction = "uploaded" | "skipped" | "dry-run" | "not-made";

export interface UploadResult {
  format: VideoFormat;
  action: UploadAction;
  videoId?: string;
  /** `not-made` のときの理由 */
  reason?: string;
  /** dry-run のときの、送る予定の中身 */
  body?: InsertBody;
}

export interface UploadOptions {
  runId: string;
  runDir: string;
  plan: PublishPlan;
  /** 上げる順 (本編が先、Shorts が後) に並べて渡す */
  formats: readonly VideoFormat[];
  containsSyntheticMedia: boolean;
  /** 既に読み込んだ `upload.json`。なければ `null` */
  record: UploadRecord | null;
  history?: readonly PublishedHistoryEntry[];
  dedupeKey?: DedupeKey;
  /** dry-run のときは使わない (API を呼ばない) */
  client?: YouTubeClient | undefined;
  dryRun: boolean;
  /**
   * 生成が Shorts を作らなかったときの理由 (`shorts-status.json`)。
   * あれば、Shorts の動画がなくても失敗にせず、Shorts だけ飛ばす。
   */
  shortsNotMadeReason?: string | undefined;
  /** 1 本上げて記録するたびに呼ぶ (state に「アップ済み」を書くため)。dry-run では呼ばない */
  onUploaded?: (format: VideoFormat, videoId: string) => Promise<void>;
  now?: () => Date;
  log: (message: string) => void;
}

/** 本編 → Shorts の順に並べ替える。 */
export function orderFormats(formats: readonly VideoFormat[]): VideoFormat[] {
  return (["landscape", "shorts"] as const).filter((f) => formats.includes(f));
}

export function videoPath(runDir: string, format: VideoFormat): string {
  return join(runDir, "out", `${format}.mp4`);
}

/**
 * 形式ごとに、非公開で上げる。
 * - 同じ実行の同じ形式が上がっていれば、上げない。
 * - 途中で止まっていれば、同じセッションの続きから送る。
 * - 上げたら記録 (`upload.json`) に書き、動画の公開の状態を取り直して確かめる。
 * - dry-run は API を呼ばず、送る中身を返すだけ。ファイルも書かない。
 */
export async function uploadVideos(options: UploadOptions): Promise<UploadResult[]> {
  const { runId, runDir, plan, containsSyntheticMedia, dryRun, log } = options;
  const now = options.now ?? (() => new Date());
  const record = structuredClone(options.record ?? newUploadRecord(runId));
  const guard = createUploadGuard({
    record,
    ...(options.history ? { history: options.history } : {}),
    ...(options.dedupeKey ? { dedupeKey: options.dedupeKey } : {}),
  });
  const client = options.client;
  if (!dryRun && !client) {
    throw new PublishError("invalid-input", "YouTube のクライアントがありません");
  }

  const results: UploadResult[] = [];
  let landscapeVideoId = guard.existingVideoId(runId, "landscape");

  for (const format of orderFormats(options.formats)) {
    const existing = guard.existingVideoId(runId, format);
    if (existing) {
      log(`${format}: 上げ済みなので飛ばします (動画 ID: ${existing})`);
      results.push({ format, action: "skipped", videoId: existing });
      continue;
    }

    if (format === "shorts" && options.shortsNotMadeReason !== undefined) {
      const reason = options.shortsNotMadeReason;
      log(`shorts: 今日は作られなかったので、本編だけ上げます (理由: ${reason})`);
      results.push({ format, action: "not-made", reason });
      continue;
    }

    const body = buildInsertBody({
      plan,
      format,
      containsSyntheticMedia,
      landscapeVideoId: landscapeVideoId ?? (dryRun ? DRY_RUN_LANDSCAPE_ID : undefined),
    });

    if (dryRun) {
      log(
        `${format}: dry-run。API は呼びません。送る予定の中身:\n${JSON.stringify(body, null, 2)}`,
      );
      results.push({ format, action: "dry-run", body });
      continue;
    }

    const path = videoPath(runDir, format);
    let bytes: Uint8Array;
    try {
      await stat(path);
      bytes = await readFile(path);
    } catch (error) {
      throw new PublishError("invalid-input", `動画のファイルを読めません: ${path}`, {
        cause: error,
      });
    }

    const entry = (record.uploads[format] ??= {});
    const save = () => writeUploadRecord(runDir, record);

    let outcome =
      entry.sessionUrl !== undefined
        ? await (client as YouTubeClient).sendFile(
            { url: entry.sessionUrl },
            bytes,
            VIDEO_CONTENT_TYPE,
          )
        : { state: "expired" as const };
    if (outcome.state === "expired") {
      const session = await (client as YouTubeClient).startSession(body, {
        size: bytes.byteLength,
        contentType: VIDEO_CONTENT_TYPE,
      });
      // 落ちても続きを送れるよう、送る前に記録する
      entry.sessionUrl = session.url;
      await save();
      log(`${format}: アップロードを始めます (${bytes.byteLength} バイト)`);
      outcome = await (client as YouTubeClient).sendFile(session, bytes, VIDEO_CONTENT_TYPE);
      if (outcome.state === "expired") {
        throw new PublishError(
          "upload-failed",
          "始めたばかりのアップロードのセッションが切れました",
        );
      }
    } else {
      log(`${format}: 途中のアップロードを続けて完了しました`);
    }

    const videoId = outcome.videoId;
    delete entry.sessionUrl;
    entry.videoId = videoId;
    entry.uploadedAt = now().toISOString();
    // 確かめる前に記録する。確かめで落ちても、二重には上げない
    await save();
    await options.onUploaded?.(format, videoId);
    if (format === "landscape") landscapeVideoId = videoId;
    log(`${format}: 上げました (動画 ID: ${videoId})`);

    const verified = await verifyPrivate(client as YouTubeClient, videoId, format, log);
    if (verified) {
      entry.verifiedPrivacy = verified;
      await save();
    }
    results.push({ format, action: "uploaded", videoId });
  }
  return results;
}

/**
 * 上げた動画の公開の状態を取り直して、非公開か確かめる。
 * 非公開でなければ失敗にする。権限がなくて読めないときは、警告だけで続ける。
 */
async function verifyPrivate(
  client: YouTubeClient,
  videoId: string,
  format: VideoFormat,
  log: (message: string) => void,
): Promise<string | undefined> {
  let status;
  try {
    status = await client.getVideoStatus(videoId);
  } catch (error) {
    const http = error instanceof PublishError ? error.cause : undefined;
    if (http instanceof HttpStatusError && (http.status === 401 || http.status === 403)) {
      log(`警告: ${format}: 権限がなく動画の状態を確かめられませんでした (動画 ID: ${videoId})`);
      return undefined;
    }
    throw error;
  }
  if (status === null) {
    log(`警告: ${format}: 動画の状態が見つかりませんでした (動画 ID: ${videoId})`);
    return undefined;
  }
  if (status.privacyStatus !== PRIVACY_STATUS || status.publishAt) {
    throw new PublishError(
      "privacy-mismatch",
      `${format} の動画 ${videoId} の状態が ${status.privacyStatus} です`,
    );
  }
  return status.privacyStatus;
}
