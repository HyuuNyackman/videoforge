import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "../core/config.js";
import {
  DEFAULT_DICTIONARY_PATH,
  PronunciationReport,
  formatDrafts,
  loadPronunciationDictionary,
  suggestEntries,
} from "../speech/dictionary/index.js";

export const DICT_USAGE = `  vf dict suggest --run-id <id> [--dict <パス>] [--config <パス>]
    台本の報告 (<runsDir>/<id>/pronunciation-report.json) から、辞書にない語の下書きを標準出力に出す`;

export interface DictOptions {
  runId: string | undefined;
  dictPath: string | undefined;
  configPath: string;
  log: (message: string) => void;
}

/** `vf dict <サブコマンド>`。辞書のファイルは書き換えない。 */
export async function runDictCommand(
  args: readonly string[],
  options: DictOptions,
): Promise<number> {
  if (args.length !== 1 || args[0] !== "suggest") {
    options.log(`不明なコマンドです: dict ${args.join(" ")}\n\n${DICT_USAGE}`);
    return 2;
  }
  if (options.runId === undefined) throw new Error("dict suggest には --run-id が要ります");
  const config = await loadConfig(options.configPath);
  const reportPath = join(config.runsDir, options.runId, "pronunciation-report.json");
  let text: string;
  try {
    text = await readFile(reportPath, "utf8");
  } catch (error) {
    throw new Error(`報告を読めません: ${reportPath}`, { cause: error });
  }
  const report = PronunciationReport.parse(JSON.parse(text));
  const dictionary = await loadPronunciationDictionary(options.dictPath ?? DEFAULT_DICTIONARY_PATH);
  options.log(formatDrafts(suggestEntries(report, dictionary)));
  return 0;
}
