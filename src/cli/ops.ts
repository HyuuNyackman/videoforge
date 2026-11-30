import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "../core/config.js";
import { jstDateDashed } from "../core/run-id.js";
import { githubApiFromEnv, type GitHubApi } from "../ops/github.js";
import { findGeneration } from "../ops/handoff.js";
import { NOTIFY_KINDS, notifyIssue, type NotifyKind } from "../ops/notify.js";
import { buildRunSummary } from "../ops/summary.js";

export const OPS_USAGE = `  vf handoff --workflow <ファイル名> [--run-id <id>]
    投稿の前に、今日 (日本時間) の成功した生成の artifact を探す。見つからなければ終了コード 3
    (--run-id を付けると、日付に関わらずその実行の artifact を探す)
  vf notify --kind generate-failed|no-generation|publish-failed [--run-url <URL>] [--detail <文>]
    GitHub の Issue で知らせる。同じ日の Issue があれば、コメントを足す
  vf summary --run-id <id> [--config <パス>]
    読みの報告と投稿の結果を、ジョブのサマリー ($GITHUB_STEP_SUMMARY) に書く`;

export interface OpsDeps {
  env: Record<string, string | undefined>;
  now: () => Date;
  log: (message: string) => void;
  /** テストで GitHub API を差し替える */
  api?: GitHubApi | undefined;
  fetch?: typeof fetch | undefined;
}

/** `$GITHUB_OUTPUT` があれば、ステップの出力として書く (値は改行を含まないものだけ)。 */
export async function writeStepOutputs(
  env: Record<string, string | undefined>,
  outputs: Record<string, string | number | boolean>,
): Promise<void> {
  const path = env.GITHUB_OUTPUT;
  if (!path) return;
  const text = Object.entries(outputs)
    .map(([key, value]) => `${key}=${String(value).replaceAll(/[\r\n]/g, " ")}\n`)
    .join("");
  await appendFile(path, text);
}

export async function runHandoffCommand(
  options: { workflow: string | undefined; runId: string | undefined },
  deps: OpsDeps,
): Promise<number> {
  if (options.workflow === undefined) throw new Error("handoff には --workflow が要ります");
  const api = deps.api ?? githubApiFromEnv(deps.env, deps.fetch);
  const result = await findGeneration({
    api,
    workflow: options.workflow,
    now: deps.now(),
    runId: options.runId,
  });
  if (!result.found) {
    deps.log(`生成の結果が見つかりません: ${result.reason}`);
    await writeStepOutputs(deps.env, { found: false });
    return 3;
  }
  deps.log(`生成の結果: ${result.artifactName} (実行 ${result.workflowRunId})`);
  await writeStepOutputs(deps.env, {
    found: true,
    workflow_run_id: result.workflowRunId,
    artifact_name: result.artifactName,
    run_id: result.runId,
  });
  return 0;
}

export async function runNotifyCommand(
  options: { kind: string | undefined; runUrl: string | undefined; detail: string | undefined },
  deps: OpsDeps,
): Promise<number> {
  const kind = NOTIFY_KINDS.find((k) => k === options.kind);
  if (kind === undefined) {
    throw new Error(`--kind は ${NOTIFY_KINDS.join(", ")} のどれかにしてください`);
  }
  const api = deps.api ?? githubApiFromEnv(deps.env, deps.fetch);
  const result = await notifyIssue(api, {
    kind: kind as NotifyKind,
    date: jstDateDashed(deps.now()),
    runUrl: options.runUrl,
    detail: options.detail,
  });
  deps.log(
    result.action === "created"
      ? `Issue #${result.number} を作りました`
      : `同じ日の Issue #${result.number} にコメントを足しました`,
  );
  return 0;
}

export async function runSummaryCommand(
  options: { runId: string | undefined; configPath: string },
  deps: OpsDeps,
): Promise<number> {
  if (options.runId === undefined) throw new Error("summary には --run-id が要ります");
  const config = await loadConfig(options.configPath);
  const markdown = await buildRunSummary(join(config.runsDir, options.runId), options.runId);
  if (markdown === "") {
    deps.log("サマリーに書くものがありません");
    return 0;
  }
  const target = deps.env.GITHUB_STEP_SUMMARY;
  if (target) await appendFile(target, `${markdown}\n`);
  else deps.log(markdown);
  return 0;
}
