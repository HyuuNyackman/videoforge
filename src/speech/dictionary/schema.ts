import { readFile } from "node:fs/promises";
import { z } from "zod";

/** 辞書のファイルの検査に失敗したときのエラー。 */
export class PronunciationError extends Error {
  override name = "PronunciationError";
}

/**
 * エンジンのユーザー辞書の品詞。VOICEVOX ENGINE と AivisSpeech Engine の
 * 両方が受け付ける値だけを使う (確かめた日: 2026-11-30)。
 */
export const WORD_TYPES = ["PROPER_NOUN", "COMMON_NOUN", "VERB", "ADJECTIVE", "SUFFIX"] as const;
export type WordType = (typeof WORD_TYPES)[number];

/** 優先度の範囲 (エンジンの上限と下限)。 */
export const PRIORITY_MIN = 0;
export const PRIORITY_MAX = 10;
export const DEFAULT_PRIORITY = 5;

const SMALL_KANA = new Set("ァィゥェォャュョヮッ");
// 2 文字で 1 モーラになる並び (VOICEVOX ENGINE の数え方)
const MORA_PATTERN =
  /[イ][ェ]|[ヴ][ャュョ]|[ウクグトド][ゥ]|[テデ][ィェャュョ]|[クグ][ヮ]|[キシチニヒミリギジヂビピ][ェャュョ]|[キニヒミリギビピ][ィ]|[クツフヴグ][ァ]|[ウクスツフヴグズ][ィ]|[ウクツフヴグ][ェォ]|[ァ-ヴー]/gu;

/** カタカナの読みのモーラ数。 */
export function countMora(reading: string): number {
  return reading.match(MORA_PATTERN)?.length ?? 0;
}

/** 読みがエンジンの受け付ける形か。受け付けないときは理由を返す。 */
function readingProblem(reading: string): string | undefined {
  if (!/^[ァ-ヴー]+$/u.test(reading)) return "読みはカタカナと長音だけにしてください";
  const chars = [...reading];
  for (const [i, ch] of chars.entries()) {
    const next = chars[i + 1];
    if (SMALL_KANA.has(ch) && next !== undefined) {
      // 「ッ」の後ろの「ッ」、小さい仮名の連続はエンジンが受け付けない
      if ((SMALL_KANA.has(next) && next !== "ッ") || (ch === "ッ" && next === "ッ")) {
        return "小さい仮名が続いています";
      }
    }
    if (ch === "ヮ" && i !== 0 && chars[i - 1] !== "ク" && chars[i - 1] !== "グ") {
      return "「ヮ」は「ク」「グ」の後ろだけに置けます";
    }
  }
  return undefined;
}

/** 表記の重なりを調べるための形 (大文字・小文字と全角・半角を区別しない)。 */
export function surfaceKey(surface: string): string {
  return surface.normalize("NFKC").toLowerCase();
}

export const PronunciationEntry = z
  .strictObject({
    /** 表記 */
    surface: z
      .string()
      .min(1)
      .refine((s) => s === s.trim(), "表記の前後に空白があります")
      .refine((s) => !/[\r\n\0,"]/u.test(s), "表記に改行・カンマ・ダブルクォートは使えません"),
    /** 読み (カタカナと長音) */
    reading: z.string().min(1),
    /** アクセントの型。0 は平板、n は n モーラ目の後で下がる。`replace` では指定できない */
    accentType: z.number().int().min(0).optional(),
    wordType: z.enum(WORD_TYPES).default("PROPER_NOUN"),
    priority: z.number().int().min(PRIORITY_MIN).max(PRIORITY_MAX).default(DEFAULT_PRIORITY),
    /** `dict`: エンジンのユーザー辞書に入れる。`replace`: 合成の前に台本の文を置き換える */
    mode: z.enum(["dict", "replace"]).default("dict"),
  })
  .superRefine((entry, ctx) => {
    const problem = readingProblem(entry.reading);
    if (problem !== undefined)
      ctx.addIssue({ code: "custom", path: ["reading"], message: problem });
    if (entry.mode === "replace") {
      if (entry.accentType !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["accentType"],
          message: "mode が replace の語はアクセントを指定できません",
        });
      }
      return;
    }
    if (entry.accentType === undefined) {
      ctx.addIssue({ code: "custom", path: ["accentType"], message: "accentType が要ります" });
    } else if (problem === undefined) {
      const moras = countMora(entry.reading);
      if (entry.accentType > moras) {
        ctx.addIssue({
          code: "custom",
          path: ["accentType"],
          message: `accentType (${entry.accentType}) が読みのモーラ数 (${moras}) を超えています`,
        });
      }
    }
  });
export type PronunciationEntry = z.infer<typeof PronunciationEntry>;

export const PronunciationDictionary = z
  .strictObject({
    version: z.literal(1),
    entries: z.array(PronunciationEntry),
  })
  .superRefine((dict, ctx) => {
    const seen = new Map<string, number>();
    for (const [i, entry] of dict.entries.entries()) {
      const key = surfaceKey(entry.surface);
      const first = seen.get(key);
      if (first !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", i, "surface"],
          message: `表記が entries[${first}] と重なっています: ${entry.surface}`,
        });
      } else {
        seen.set(key, i);
      }
    }
  });
export type PronunciationDictionary = z.infer<typeof PronunciationDictionary>;

/** 読み込み済みの値 (JSON など) を検査する。 */
export function parsePronunciationDictionary(raw: unknown): PronunciationDictionary {
  const result = PronunciationDictionary.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `- ${issue.path.join(".") || "(全体)"}: ${issue.message}`,
    );
    throw new PronunciationError(`読みの辞書が正しくありません\n${lines.join("\n")}`);
  }
  return result.data;
}

export const DEFAULT_DICTIONARY_PATH = "config/pronunciation.json";

/** 辞書のファイルを読んで検査する。 */
export async function loadPronunciationDictionary(
  path: string = DEFAULT_DICTIONARY_PATH,
): Promise<PronunciationDictionary> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw new PronunciationError(`辞書のファイルを読めません: ${path}`, { cause: error });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new PronunciationError(`辞書のファイルが JSON ではありません: ${path}`, { cause: error });
  }
  return parsePronunciationDictionary(raw);
}
