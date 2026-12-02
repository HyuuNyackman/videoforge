import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { applyFormatsOverride, loadConfig } from "../core/config.js";
import { jstDateDashed } from "../core/run-id.js";
import { createSpeechEngineClient, ENGINES } from "../speech/index.js";
import {
  archiveStoreFromEnv,
  currentSha,
  remotionVersion,
  stageArchive,
  type ArchiveStore,
} from "../ops/archive.js";
import { githubApiFromEnv, type GitHubApi } from "../ops/github.js";
import { findGeneration } from "../ops/handoff.js";
import { NOTIFY_KINDS, notifyGmail, type NotifyKind } from "../ops/notify.js";
import { buildRunSummary } from "../ops/summary.js";

export const OPS_USAGE = `  vf handoff --workflow <ファイル名> [--run-id <id>]
    投稿の前に、今日 (日本時間) の成功した生成の artifact を探す。見つからなければ終了コード 3
    (--run-id を付けると、日付に関わらずその実行の artifact を探す)
  vf notify --kind generate-failed|quota-exhausted|no-generation|publish-failed --workflow <名前> [--run-id <id>] [--stage <段階>] [--error-kind <種類>] [--run-url <URL>]
    失敗を Gmail API で知らせる。NOTIFY_* の環境変数がなければ、送らずに警告だけ出す。送れなかったときは、ジョブのサマリーに警告を書く (終了コードは 0)
  vf summary --run-id <id> [--config <パス>]
    読みの報告と投稿の結果を、ジョブのサマリー ($GITHUB_STEP_SUMMARY) に書く
  vf archive collect --run-id <id> --out <ディレクトリ> [--manifest] [--config <パス>]
    実行の軽い生成物 (許可の一覧にあるものだけ) を --out に集める。--manifest で再現のための manifest.json も作る
  vf archive push --run-id <id> --input <ディレクトリ> [--dry-run]
    集めたものを、孤立ブランチ archive の runs/<日付>/<実行の ID>/ に push する (dry-run では何もしない)`;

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
  options: {
    kind: string | undefined;
    workflow: string | undefined;
    runId: string | undefined;
    stage: string | undefined;
    errorKind: string | undefined;
    runUrl: string | undefined;
  },
  deps: OpsDeps,
): Promise<number> {
  const kind = NOTIFY_KINDS.find((k) => k === options.kind);
  if (kind === undefined) {
    throw new Error(`--kind は ${NOTIFY_KINDS.join(", ")} のどれかにしてください`);
  }
  if (options.workflow === undefined) throw new Error("notify には --workflow が要ります");
  const result = await notifyGmail(
    deps.env,
    {
      kind: kind as NotifyKind,
      workflow: options.workflow,
      date: jstDateDashed(deps.now()),
      runId: options.runId,
      stage: options.stage,
      errorKind: options.errorKind,
      runUrl: options.runUrl,
    },
    deps.fetch,
  );
  if (result.action === "sent") {
    deps.log("失敗をメールで知らせました");
    return 0;
  }
  const warning =
    result.action === "skipped"
      ? `通知を送っていません (${result.reason})`
      : `通知を送れませんでした。失敗に気づけないので、実行の画面を確かめてください (${result.reason})`;
  deps.log(`警告: ${warning}`);
  // 送れなかったことに気づけるよう、ジョブのサマリーにも書く。通知の失敗では job を落とさない
  const summaryPath = deps.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) await appendFile(summaryPath, `### ⚠️ 失敗の通知\n\n${warning}\n`);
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

export interface ArchiveCommandOptions {
  action: string | undefined;
  runId: string | undefined;
  out: string | undefined;
  input: string | undefined;
  manifest: boolean;
  dryRun: boolean;
  configPath: string;
}

export interface ArchiveDeps extends OpsDeps {
  /** テストで archive の置き場所を差し替える */
  archive?: Pick<ArchiveStore, "push"> | undefined;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KiB`;
}

export async function runArchiveCommand(
  options: ArchiveCommandOptions,
  deps: ArchiveDeps,
): Promise<number> {
  if (options.runId === undefined) throw new Error("archive には --run-id が要ります");
  if (!/^[A-Za-z0-9_-]+$/.test(options.runId)) {
    throw new Error(`--run-id は英数字・_・- だけにしてください: ${options.runId}`);
  }
  if (options.action === "collect") {
    if (options.out === undefined) throw new Error("archive collect には --out が要ります");
    const config = applyFormatsOverride(await loadConfig(options.configPath), deps.env.VF_FORMATS);
    const runDir = join(config.runsDir, options.runId);
    let engineVersion: string | null = null;
    if (options.manifest && !options.dryRun) {
      const baseUrl = config.speech.baseUrl ?? ENGINES[config.speech.engine].defaultUrl;
      try {
        engineVersion = await createSpeechEngineClient({
          baseUrl,
          ...(deps.fetch ? { fetch: deps.fetch } : {}),
        }).health();
      } catch {
        deps.log("エンジンの版を取れませんでした (manifest には null で書きます)");
      }
    }
    const { files, totalBytes } = await stageArchive({
      runDir,
      outDir: options.out,
      manifest: options.manifest
        ? {
            runId: options.runId,
            config,
            now: deps.now(),
            sha: await currentSha(deps.env),
            remotionVersion: await remotionVersion(),
            engineVersion,
          }
        : undefined,
    });
    deps.log(
      `archive: ${files.length} ファイル、合計 ${formatBytes(totalBytes)} (${totalBytes} バイト)`,
    );
    for (const file of files) deps.log(`  ${file.path} ${formatBytes(file.bytes)}`);
    return 0;
  }
  if (options.action === "push") {
    if (options.input === undefined) throw new Error("archive push には --input が要ります");
    if (options.dryRun) {
      deps.log("dry-run なので、archive には push しません");
      return 0;
    }
    const store = deps.archive ?? archiveStoreFromEnv(deps.env);
    if (!store) {
      throw new Error(
        "archive の置き場所がありません (ARCHIVE_REMOTE か GITHUB_REPOSITORY と GITHUB_TOKEN)",
      );
    }
    await store.push({
      runId: options.runId,
      dir: options.input,
      fallbackDate: jstDateDashed(deps.now()),
    });
    deps.log(`archive: ${options.runId} を push しました`);
    return 0;
  }
  throw new Error("archive には collect か push を指定してください");
}
