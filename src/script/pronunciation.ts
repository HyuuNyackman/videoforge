import type { Script } from "../core/script-schema.js";
import {
  surfaceKey,
  type PronunciationDictionary,
  type PronunciationReport,
} from "../speech/dictionary/index.js";
import { scriptLines } from "./check.js";

const KATAKANA = /^[ァ-ヴー]+$/u;
const LATIN_WORD = /[A-Za-z][A-Za-z0-9.+#-]*/gu;

export type DropReason = "not-katakana" | "not-in-script" | "in-dictionary" | "duplicate";

export interface PronunciationReview {
  /** 使える読みの案 (台本の `pronunciations` はこれに置き換える) */
  proposals: { surface: string; reading: string }[];
  dropped: { surface: string; reading: string; reason: DropReason }[];
  /** 辞書にも案にもない英字の語 */
  unregistered: { surface: string; count: number }[];
}

/** 英字の語の末尾の `.`・`-` (文末の句点など) を外す。 */
function trimWord(word: string): string {
  return word.replace(/[.-]+$/u, "");
}

/**
 * 読みの案の検査と、未登録の語の検出。
 * 読みがカタカナでないもの、表記が台本に出てこないものは捨てる。
 * 辞書と表記が重なるものは、辞書の読みを使うので案から外す。
 */
export function reviewPronunciations(
  script: Script,
  dictionary: PronunciationDictionary,
): PronunciationReview {
  const texts = scriptLines(script).map((line) => line.text);
  const haystack = surfaceKey(texts.join("\n"));
  const inDictionary = new Set(dictionary.entries.map((entry) => surfaceKey(entry.surface)));

  const proposals: PronunciationReview["proposals"] = [];
  const dropped: PronunciationReview["dropped"] = [];
  const seen = new Set<string>();
  for (const { surface, reading } of script.pronunciations) {
    const key = surfaceKey(surface);
    const reason: DropReason | undefined = !KATAKANA.test(reading)
      ? "not-katakana"
      : !haystack.includes(key)
        ? "not-in-script"
        : inDictionary.has(key)
          ? "in-dictionary"
          : seen.has(key)
            ? "duplicate"
            : undefined;
    if (reason !== undefined) {
      dropped.push({ surface, reading, reason });
      continue;
    }
    seen.add(key);
    proposals.push({ surface, reading });
  }

  const known = new Set([...inDictionary, ...seen]);
  const counts = new Map<string, { surface: string; count: number }>();
  for (const text of texts) {
    for (const match of text.matchAll(LATIN_WORD)) {
      const surface = trimWord(match[0]);
      if (surface === "") continue;
      const key = surfaceKey(surface);
      if (known.has(key)) continue;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { surface, count: 1 });
    }
  }
  return { proposals, dropped, unregistered: [...counts.values()] };
}

export function toReport(review: PronunciationReview): PronunciationReport {
  return {
    proposals: review.proposals,
    unregistered: review.unregistered,
    dropped: review.dropped,
  };
}
