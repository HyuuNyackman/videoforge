import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EngineId, SpeechEngineClient, Voice } from "../client.js";
import {
  applyReplacements,
  type PronunciationEntry,
  type UserDictClient,
} from "../dictionary/index.js";
import { wavDurationMs } from "../wav.js";
import { wavFileName, type DictMode } from "./naming.js";
import { median, rtf } from "./rtf.js";
import type { AuditionSentence } from "./script.js";

export type DictChoice = DictMode | "both";

export function dictModes(choice: DictChoice): DictMode[] {
  return choice === "both" ? ["off", "on"] : [choice];
}

export interface AuditionTarget {
  engine: EngineId;
  client: SpeechEngineClient;
  userDict: UserDictClient;
  voices: Voice[];
}

export interface AuditionRow {
  engine: EngineId;
  speakerName: string;
  styleName: string;
  styleId: number;
  sentenceId: string;
  dict: DictMode;
  chars: number;
  audioSeconds: number;
  /** `repeat` 回の合成の中央値 */
  synthSeconds: number;
  rtf: number;
  wavFile: string;
}

export interface AuditionOptions {
  targets: readonly AuditionTarget[];
  sentences: readonly AuditionSentence[];
  /** 辞書のファイルの語。`on` のときにユーザー辞書へ入れ、`replace` の語は文を置き換える */
  entries: readonly PronunciationEntry[];
  dict: DictChoice;
  speed: number;
  /** 1 つの組み合わせを何回合成して中央値を取るか */
  repeat: number;
  outDir: string;
  /** ミリ秒の時計 (テストで差し替える) */
  clock?: () => number;
  log?: (message: string) => void;
}

/**
 * 声 × 文 × 辞書のありなしで合成し、WAV を `outDir` に書く。
 *
 * - ユーザー辞書は始めに退避し、終わったら (途中で失敗しても) 元に戻す。
 *   元に戻せなかったときは、退避した内容を `outDir` に書いてからエラーにする。
 * - RTF は、声ごとの最初の 1 回 (モデルの読み込みを含む温め) を測らずに捨て、
 *   残りの `repeat` 回の中央値にする。
 */
export async function runAudition(options: AuditionOptions): Promise<AuditionRow[]> {
  const { targets, sentences, entries, speed, repeat, outDir } = options;
  const clock = options.clock ?? (() => performance.now());
  const log = options.log ?? (() => {});
  await mkdir(outDir, { recursive: true });

  const rows: AuditionRow[] = [];
  for (const target of targets) {
    log(`${target.engine}: ユーザー辞書を退避します`);
    const backup = await target.userDict.getUserDict();
    let failure: unknown;
    try {
      const warmed = new Set<number>();
      for (const dict of dictModes(options.dict)) {
        log(`${target.engine}: 辞書 ${dict === "on" ? "あり" : "なし"}`);
        await target.userDict.replaceUserDict(dict === "on" ? entries : []);
        for (const voice of target.voices) {
          for (const sentence of sentences) {
            const text = dict === "on" ? applyReplacements(sentence.text, entries) : sentence.text;
            const request = { text, styleId: voice.styleId, speedScale: speed };
            if (!warmed.has(voice.styleId)) {
              warmed.add(voice.styleId);
              await target.client.synthesize(request);
            }
            const seconds: number[] = [];
            let first: Uint8Array | undefined;
            for (let i = 0; i < repeat; i++) {
              const start = clock();
              const wav = await target.client.synthesize(request);
              seconds.push((clock() - start) / 1000);
              first ??= wav;
            }
            const wavFile = wavFileName({
              engine: target.engine,
              speakerName: voice.speakerName,
              styleName: voice.styleName,
              styleId: voice.styleId,
              sentenceId: sentence.id,
              dict,
            });
            await writeFile(join(outDir, wavFile), first!);
            const audioSeconds = wavDurationMs(first!) / 1000;
            const synthSeconds = median(seconds);
            rows.push({
              engine: target.engine,
              speakerName: voice.speakerName,
              styleName: voice.styleName,
              styleId: voice.styleId,
              sentenceId: sentence.id,
              dict,
              chars: [...sentence.text].length,
              audioSeconds,
              synthSeconds,
              rtf: rtf(synthSeconds, audioSeconds),
              wavFile,
            });
          }
        }
      }
    } catch (error) {
      failure = error;
    }
    try {
      await target.userDict.replaceUserDict(backup);
      log(`${target.engine}: ユーザー辞書を元に戻しました`);
    } catch (restoreError) {
      const backupPath = join(outDir, `user-dict-backup-${target.engine}.json`);
      await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`).catch(() => {});
      throw new Error(
        `${target.engine} のユーザー辞書を元に戻せませんでした。退避した内容: ${backupPath}` +
          (failure === undefined ? "" : ` (その前の失敗: ${String(failure)})`),
        { cause: restoreError },
      );
    }
    if (failure !== undefined) throw failure;
  }
  return rows;
}
