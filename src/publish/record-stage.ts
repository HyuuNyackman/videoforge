import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StageDefinition } from "../core/runner.js";
import {
  recordPublished,
  toDateString,
  type StateData,
  type StateStore,
  type VideoIds,
} from "../state/index.js";
import { PublishError } from "./errors.js";
import { PublishPlan } from "./metadata.js";
import { UPLOAD_FILE, readUploadRecord, type PublishedHistoryEntry } from "./record.js";
import { PUBLISH_FILE } from "./stage.js";

/** `record` の段階が、終わった印として置くファイル。 */
export const RECORDED_FILE = "recorded.json";

export interface RecordStageDeps {
  /** state の置き場所。なければ、dry-run 以外は失敗にする */
  store?: Pick<StateStore, "read" | "update"> | undefined;
  now?: () => Date;
}

/** state の履歴を、投稿の二重の防止 (`upload` の段階) が読む形にする。 */
export function historyLoader(
  store: Pick<StateStore, "read"> | undefined,
): (() => Promise<readonly PublishedHistoryEntry[]>) | undefined {
  if (!store) return undefined;
  return async () =>
    (await store.read()).history
      .filter((entry) => entry.status !== "selected")
      .map((entry) => ({ runId: entry.runId, videoIds: entry.videoIds }));
}

/**
 * `record` の段階: 上げた動画の ID を、state の履歴に `published` として書く。
 * dry-run では state に書かない。`upload.json` に ID がないとき (別の実行で上げた)
 * は、履歴の「アップ済み」の ID を使う。二重に動かしても結果は同じ。
 */
export function createRecordStage(deps: RecordStageDeps = {}): StageDefinition {
  return {
    name: "record",
    inputs: [PUBLISH_FILE, UPLOAD_FILE],
    outputs: [RECORDED_FILE],
    run: async (ctx) => {
      const now = (deps.now ?? (() => new Date()))();
      const plan = PublishPlan.parse(
        JSON.parse(await readFile(join(ctx.runDir, PUBLISH_FILE), "utf8")),
      );
      const record = await readUploadRecord(ctx.runDir);
      const videoIds: VideoIds = {};
      for (const format of ["landscape", "shorts"] as const) {
        const id = record?.uploads[format]?.videoId;
        if (id) videoIds[format] = id;
      }
      const hasIds = Object.keys(videoIds).length > 0;
      const date = toDateString(now);
      const marker = (extra: Record<string, unknown>) =>
        writeFile(
          join(ctx.runDir, RECORDED_FILE),
          `${JSON.stringify({ runId: ctx.runId, key: plan.topicKey, date, ...extra }, null, 2)}\n`,
        );

      if (ctx.dryRun) {
        ctx.log("record: dry-run なので state に書きません");
        await marker({ dryRun: true, videoIds });
        return;
      }
      if (!deps.store) {
        throw new PublishError("invalid-input", "state に書き込めないため、投稿を記録できません");
      }
      if (!hasIds) {
        const found = (await deps.store.read()).history.find(
          (e) => e.runId === ctx.runId && e.key === plan.topicKey && e.status !== "selected",
        );
        if (found?.status === "published") {
          ctx.log("record: 履歴に記録済みなので、何もしません");
          await marker({ dryRun: false, videoIds: found.videoIds ?? {}, alreadyRecorded: true });
          return;
        }
        if (!found?.videoIds || Object.keys(found.videoIds).length === 0) {
          throw new PublishError("invalid-input", `${UPLOAD_FILE} に動画の ID がありません`);
        }
        Object.assign(videoIds, found.videoIds);
      }
      await deps.store.update((data: StateData) =>
        recordPublished(data, { key: plan.topicKey, runId: ctx.runId, date, videoIds }),
      );
      ctx.log(`record: published を記録しました (${plan.topicKey})`);
      await marker({ dryRun: false, videoIds });
    },
  };
}

/**
 * artifact に入れてよい形の `upload.json` (`upload.public.json`) を書く。
 * 再開用のアップロードの URL (`sessionUrl`) は、持っていれば続きを送れる値なので外す。
 * 公開のリポジトリの artifact は誰でも取れる。
 */
export const PUBLIC_UPLOAD_FILE = "upload.public.json";

export async function writePublicUploadRecord(runDir: string): Promise<boolean> {
  const record = await readUploadRecord(runDir);
  if (record === null) return false;
  const uploads = Object.fromEntries(
    Object.entries(record.uploads).map(([format, entry]) => {
      const copy = { ...entry };
      delete copy.sessionUrl;
      return [format, copy];
    }),
  );
  await writeFile(
    join(runDir, PUBLIC_UPLOAD_FILE),
    `${JSON.stringify({ ...record, uploads }, null, 2)}\n`,
  );
  return true;
}
