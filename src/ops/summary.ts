import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PronunciationReport } from "../speech/dictionary/index.js";
import { PUBLIC_UPLOAD_FILE } from "../publish/record-stage.js";
import { UploadRecord } from "../publish/record.js";

const REPORT_FILE = "pronunciation-report.json";

async function readOptional(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function code(text: string): string {
  return `\`${text.replaceAll("`", "'").replaceAll("|", "/")}\``;
}

/** 読みの報告 (`pronunciation-report.json`) の、ジョブのサマリー向けの Markdown。 */
export function pronunciationSummary(report: PronunciationReport): string {
  const lines = ["### 読みの報告", ""];
  lines.push(
    `- 台本の読みの案: ${report.proposals.length} 件`,
    `- 辞書にない英字の語: ${report.unregistered.length} 件`,
    `- 捨てた案: ${report.dropped.length} 件`,
  );
  if (report.unregistered.length > 0) {
    lines.push("", "| 辞書にない語 | 回数 |", "| --- | --- |");
    for (const word of report.unregistered) lines.push(`| ${code(word.surface)} | ${word.count} |`);
    lines.push("", "辞書の下書きは `pnpm vf dict suggest --run-id <実行の ID>` で出せます。");
  }
  if (report.proposals.length > 0) {
    lines.push("", "| 表記 | 読みの案 |", "| --- | --- |");
    for (const p of report.proposals) lines.push(`| ${code(p.surface)} | ${p.reading} |`);
  }
  return lines.join("\n");
}

/** 投稿の結果の、ジョブのサマリー向けの Markdown。 */
export function uploadSummary(record: UploadRecord): string {
  const lines = ["### 投稿の結果", ""];
  const entries = Object.entries(record.uploads);
  if (entries.length === 0) lines.push("上がった動画はありません。");
  for (const [format, entry] of entries) {
    if (entry?.videoId) {
      lines.push(
        `- ${format}: 動画 ID ${code(entry.videoId)} (非公開)。` +
          `確認と公開は [YouTube Studio](https://studio.youtube.com/video/${entry.videoId}/edit) で人が行います`,
      );
    } else if (entry?.skippedReason) {
      lines.push(`- ${format}: 作られなかったので上げていません (理由: ${entry.skippedReason})`);
    } else {
      lines.push(`- ${format}: まだ上がっていません`);
    }
  }
  return lines.join("\n");
}

/** 実行のディレクトリから、サマリーの Markdown を組む。報告も投稿の記録もなければ空。 */
export async function buildRunSummary(runDir: string, runId: string): Promise<string> {
  const parts: string[] = [];
  const report = await readOptional(join(runDir, REPORT_FILE));
  if (report !== undefined) parts.push(pronunciationSummary(PronunciationReport.parse(report)));
  const upload = await readOptional(join(runDir, PUBLIC_UPLOAD_FILE));
  if (upload !== undefined) parts.push(uploadSummary(UploadRecord.parse(upload)));
  if (parts.length === 0) return "";
  return [`## 実行 ${runId}`, "", ...parts].join("\n\n");
}
