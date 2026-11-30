import { isRunOfDate, jstDate } from "../core/run-id.js";
import type { GitHubApi } from "./github.js";

/** 生成の artifact の名前の前につく文字。名前は `video-<runId>`。 */
export const ARTIFACT_PREFIX = "video-";

export type Handoff =
  | {
      found: true;
      /** artifact を取る元の、生成のワークフローの実行の番号 */
      workflowRunId: number;
      artifactName: string;
      /** `vf publish --run-id` に渡す値 */
      runId: string;
      runUrl: string;
    }
  | { found: false; reason: string };

export interface HandoffOptions {
  api: Pick<GitHubApi, "listSuccessfulRuns" | "listRunArtifacts">;
  /** 生成のワークフローのファイル名 (例: `generate.yml`) */
  workflow: string;
  now: Date;
  /**
   * 手動で動かすとき、取りたい実行の ID。指定すると日付は見ず、その artifact を探す。
   * 指定しなければ、今日 (日本時間) の成功した生成だけを探す。
   */
  runId?: string | undefined;
}

/**
 * 生成の結果を探す。
 * - 自動: 今日 (日本時間) に作られた、成功した実行のうち、新しいほうの artifact。
 *   前の日の残りは取らない (1 日に上げるのは 1 本まで)。
 * - 手動 (`runId` あり): その ID の artifact を持つ、成功した実行。
 */
export async function findGeneration(options: HandoffOptions): Promise<Handoff> {
  const today = jstDate(options.now);
  const runs = [...(await options.api.listSuccessfulRuns(options.workflow))].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const candidates =
    options.runId === undefined
      ? runs.filter((run) => jstDate(new Date(run.created_at)) === today)
      : runs;
  if (candidates.length === 0) {
    return {
      found: false,
      reason:
        options.runId === undefined
          ? `今日 (${today}) に成功した生成の実行がありません`
          : "成功した生成の実行がありません",
    };
  }
  for (const run of candidates) {
    const artifacts = (await options.api.listRunArtifacts(run.id)).filter(
      (a) => !a.expired && a.name.startsWith(ARTIFACT_PREFIX),
    );
    for (const artifact of artifacts) {
      const runId = artifact.name.slice(ARTIFACT_PREFIX.length);
      if (options.runId !== undefined ? runId === options.runId : isRunOfDate(runId, today)) {
        return {
          found: true,
          workflowRunId: run.id,
          artifactName: artifact.name,
          runId,
          runUrl: run.html_url,
        };
      }
    }
  }
  return {
    found: false,
    reason:
      options.runId === undefined
        ? `今日 (${today}) の成功した生成の実行に、使える artifact がありません`
        : `実行 ${options.runId} の artifact が見つかりません (保持の期限が切れたかもしれません)`,
  };
}
