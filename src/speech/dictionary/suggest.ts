import { z } from "zod";
import { countMora, surfaceKey, type PronunciationDictionary } from "./schema.js";

/** 台本の生成が書く報告 (`runs/<runId>/pronunciation-report.json`) のうち、下書きに使う部分。 */
export const PronunciationReport = z.object({
  /** LLM の読みの案 */
  proposals: z.array(z.object({ surface: z.string(), reading: z.string() })).default([]),
  /** 辞書にも案にもない英字の語と、台本に出た回数 */
  unregistered: z
    .array(z.object({ surface: z.string(), count: z.number().int().min(1) }))
    .default([]),
  /** 検査で捨てた案と、その理由 (カタカナでない・台本にない・辞書にある・重複) */
  dropped: z
    .array(z.object({ surface: z.string(), reading: z.string(), reason: z.string() }))
    .default([]),
});
export type PronunciationReport = z.infer<typeof PronunciationReport>;

/** 辞書の項目の下書き。持ち主が聞いて確かめてから `config/pronunciation.json` に写す。 */
export interface DraftEntry {
  surface: string;
  /** 読み。LLM の案がないときは空 (人が書く) */
  reading: string;
  /** 仮の値。聞いて直す */
  accentType: number;
  /** 下書きの由来 */
  source: "llm" | "unregistered";
  /** 台本に出た回数 (未登録の語だけ) */
  count?: number;
}

/** 報告から、辞書にまだない語の下書きを作る。LLM の案が先、出た回数の多い順。 */
export function suggestEntries(
  report: PronunciationReport,
  dictionary: PronunciationDictionary,
): DraftEntry[] {
  const known = new Set(dictionary.entries.map((entry) => surfaceKey(entry.surface)));
  const drafts: DraftEntry[] = [];
  for (const proposal of report.proposals) {
    const key = surfaceKey(proposal.surface);
    if (known.has(key)) continue;
    known.add(key);
    // アクセントは仮。平板にしておく
    const reading = /^[ァ-ヴー]+$/u.test(proposal.reading) ? proposal.reading : "";
    drafts.push({ surface: proposal.surface, reading, accentType: 0, source: "llm" });
  }
  const rest = report.unregistered.toSorted((a, b) => b.count - a.count);
  for (const item of rest) {
    const key = surfaceKey(item.surface);
    if (known.has(key)) continue;
    known.add(key);
    drafts.push({
      surface: item.surface,
      reading: "",
      accentType: 0,
      source: "unregistered",
      count: item.count,
    });
  }
  return drafts;
}

/** 下書きを JSON の文字列にする。読みが埋まっていない項目は、モーラ数の検査を通らないので `reading` が空。 */
export function formatDrafts(drafts: readonly DraftEntry[]): string {
  return JSON.stringify(
    {
      note: "アクセントは仮の値です。聞いて確かめてから config/pronunciation.json に写してください",
      entries: drafts.map((d) => ({ ...d, moras: d.reading ? countMora(d.reading) : 0 })),
    },
    null,
    2,
  );
}
