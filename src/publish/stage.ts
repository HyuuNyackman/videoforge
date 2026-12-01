import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { StageDefinition } from "../core/runner.js";
import { readShortsStatus } from "../core/shorts-status.js";
import { recordUploaded, toDateString, type StateData, type StateStore } from "../state/index.js";
import { PublishError } from "./errors.js";
import { PublishPlan } from "./metadata.js";
import { credentialsFromEnv, fetchAccessToken, type FetchFn } from "./oauth.js";
import {
  UPLOAD_FILE,
  newUploadRecord,
  readUploadRecord,
  writeUploadRecord,
  type PublishedHistoryEntry,
} from "./record.js";
import { uploadVideos } from "./upload.js";
import { YouTubeClient } from "./youtube.js";

export const PUBLISH_FILE = "publish.json";

export interface UploadStageDeps {
  env: Record<string, string | undefined>;
  fetch?: FetchFn;
  /** state の投稿の履歴。二重の防止に使う。なければ `upload.json` だけで判定する */
  loadHistory?: () => Promise<readonly PublishedHistoryEntry[]>;
  /** state の置き場所。あれば、1 本上げるたびに「アップ済み」を書く (dry-run では書かない) */
  store?: Pick<StateStore, "update"> | undefined;
  now?: () => Date;
}

async function readPlan(runDir: string): Promise<PublishPlan> {
  const path = join(runDir, PUBLISH_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new PublishError("invalid-input", `${PUBLISH_FILE} を読めません: ${path}`, {
      cause: error,
    });
  }
  const parsed = PublishPlan.safeParse(raw);
  if (!parsed.success) {
    throw new PublishError("invalid-input", `${PUBLISH_FILE} の形が正しくありません`, {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

/** `upload` の段階。dry-run では API を呼ばず、トークンも読まない。 */
export function createUploadStage(deps: UploadStageDeps): StageDefinition {
  return {
    name: "upload",
    inputs: [PUBLISH_FILE, "out"],
    outputs: [UPLOAD_FILE],
    hashExtra: (ctx) =>
      `${ctx.config.formats.join(",")}:${ctx.config.youtube.containsSyntheticMedia}`,
    run: async (ctx) => {
      const plan = await readPlan(ctx.runDir);
      const record = await readUploadRecord(ctx.runDir);
      let client: YouTubeClient | undefined;
      if (!ctx.dryRun) {
        const accessToken = await fetchAccessToken(credentialsFromEnv(deps.env), deps.fetch);
        client = new YouTubeClient({ accessToken, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
      }
      const shortsStatus = await readShortsStatus(ctx.runDir);
      const history = (await deps.loadHistory?.()) ?? [];
      const results = await uploadVideos({
        runId: ctx.runId,
        runDir: ctx.runDir,
        plan,
        formats: ctx.config.formats,
        containsSyntheticMedia: ctx.config.youtube.containsSyntheticMedia,
        record,
        history,
        client,
        dryRun: ctx.dryRun,
        shortsNotMadeReason: shortsStatus?.status === "skipped" ? shortsStatus.reason : undefined,
        ...(!ctx.dryRun && deps.store
          ? {
              onUploaded: async (format, videoId) => {
                const date = toDateString((deps.now ?? (() => new Date()))());
                await deps.store?.update((data: StateData) =>
                  recordUploaded(data, {
                    key: plan.topicKey,
                    runId: ctx.runId,
                    date,
                    videoIds: { [format]: videoId },
                  }),
                );
              },
            }
          : {}),
        ...(deps.now ? { now: deps.now } : {}),
        log: ctx.log,
      });
      // dry-run は記録を書き換えない。段階の出力として、なければ空のものだけ置く
      if (ctx.dryRun && record === null) {
        await writeUploadRecord(ctx.runDir, newUploadRecord(ctx.runId));
      }
      if (!ctx.dryRun) {
        // 履歴から上げ済みと分かって飛ばした形式も、記録に残す (`record` と artifact の入力になる)
        const current = (await readUploadRecord(ctx.runDir)) ?? newUploadRecord(ctx.runId);
        let changed = (await readUploadRecord(ctx.runDir)) === null;
        for (const result of results) {
          const entry = (current.uploads[result.format] ??= {});
          if (result.action === "skipped" && result.videoId && !entry.videoId) {
            entry.videoId = result.videoId;
            changed = true;
          }
          if (result.action === "not-made" && entry.skippedReason !== result.reason) {
            entry.skippedReason = result.reason;
            changed = true;
          }
        }
        if (changed) await writeUploadRecord(ctx.runDir, current);
      }
      ctx.log(results.map((r) => `${r.format}=${r.action}`).join(" "));
    },
  };
}
