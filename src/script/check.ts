import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Script } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import { findTerm } from "../select/vet.js";

/** 元の本文と、これ以上の長さで同じ文字列が続いたら写しの候補とみなす (文字数)。 */
export const COPY_RUN_LIMIT = 30;
/** 候補の一致のうち、日本語の字がこれ以上含まれるものを写しとみなす (製品名や語の並びを通すため)。 */
export const COPY_RUN_JP_MIN = 15;
/** 日本語の字が少ない一致 (英数字の並び) は、これ以上の長さのときだけ写しとみなす (文字数)。 */
export const COPY_RUN_ASCII_LIMIT = 50;
/** セリフの 5 文字の並びのうち、元の本文にもある割合の上限。初めの値で、使いながら見直す。 */
export const COPY_NGRAM_MAX_RATIO = 0.2;
/** 重なりで落ちたとき、作り直しに伝える目標の割合 (上限より低くして、余裕を持たせる) */
export const COPY_NGRAM_TARGET_RATIO = 0.1;
const NGRAM = 5;
/** コードの場面の 1 行が、元の本文にそのまま出ていたら写しとみなす字数 (空白を除く) */
export const SNIPPET_COPY_MIN = 14;

export interface CheckProblem {
  code:
    | "copy-run"
    | "copy-ngram"
    | "missing-role"
    | "insult"
    | "preamble"
    | "opening-question"
    | "loop-copy"
    | "loop-unlinked"
    | "title-no-name"
    | "thumbnail-missing"
    | "thumbnail-long"
    | "material-word"
    | "hedged"
    | "unknown-lines"
    | "points-heavy";
  message: string;
  /** 問題のあるセリフの id */
  lineId?: string;
}

export interface ScriptCheck {
  ok: boolean;
  problems: CheckProblem[];
  stats: { copyRatio: number };
}

/** 比べる前の形: 全角・半角をそろえ、小文字にし、空白を除く。 */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

const JAPANESE_CHAR = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u;

function japaneseCount(text: string): number {
  return [...text].filter((char) => JAPANESE_CHAR.test(char)).length;
}

/** `chars` の `start` から、元の本文 `src` にそのまま出ている最長の並びの字数。最初の `COPY_RUN_LIMIT` 字は一致している前提。 */
function matchedRunLength(chars: string[], start: number, src: string): number {
  let end = start + COPY_RUN_LIMIT;
  while (end < chars.length && src.includes(chars.slice(start, end + 1).join(""))) end++;
  return end - start;
}

/** 数字・固有名詞・技術用語になる、英数字の語 (率の数え方から除く) */
const ASCII_WORD = /[a-z0-9][a-z0-9._+\-/:#@]*/g;

/**
 * 5 文字の並び。英数字の語 (数字・製品名・技術用語) は、言い換えられないので除き、
 * その前後をまたぐ並びは作らない。文は、除いた語で区切って数える。
 */
function grams(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(ASCII_WORD)) {
    const chars = [...part];
    for (let i = 0; i + NGRAM <= chars.length; i++) out.push(chars.slice(i, i + NGRAM).join(""));
  }
  return out;
}

/** 台本のセリフ (本編と Shorts の始め・終わり)。 */
export function scriptLines(script: Script): { id: string; text: string }[] {
  return [
    ...script.sections.flatMap((section) => section.lines),
    script.shorts.hook,
    script.shorts.outro,
  ];
}

/**
 * 元の本文の写しの検査。
 * `source` は第三者の文章 (記事・README など) で、連続一致と重なりの率の両方で見る。
 * `own` は持ち主自身のメモの本文で、そのまま読み上げないよう連続一致だけで見る
 * (同じ題材の用語が共通するだけで、重なりの率が上がるため、率には入れない)。
 */
export function checkCopy(
  script: Script,
  source: string,
  own = "",
): Pick<ScriptCheck, "problems" | "stats"> {
  const problems: CheckProblem[] = [];
  const src = normalize(own === "" ? source : `${source}\n${own}`);
  const srcGrams = new Set(grams(normalize(source)));
  const lineGrams = new Set<string>();

  for (const line of scriptLines(script)) {
    const chars = [...normalize(line.text)];
    for (let i = 0; i + COPY_RUN_LIMIT <= chars.length; i++) {
      const window = chars.slice(i, i + COPY_RUN_LIMIT).join("");
      if (!src.includes(window)) continue;
      const length = matchedRunLength(chars, i, src);
      const run = chars.slice(i, i + length).join("");
      const japanese = japaneseCount(run);
      if (japanese < COPY_RUN_JP_MIN && length < COPY_RUN_ASCII_LIMIT) continue;
      problems.push({
        code: "copy-run",
        lineId: line.id,
        message: `${line.id}: 元の本文と同じ文字列が ${length} 字続いています (日本語 ${japanese} 字、「${run}」)。自分の言葉で言い換えてください`,
      });
      break;
    }
    for (const gram of grams(chars.join(""))) lineGrams.add(gram);
  }

  // コードの場面: 元の本文の写しにならない、短い例にする
  for (const scene of script.shorts.scenes ?? []) {
    if (scene.component !== "snippet") continue;
    const copied = scene.lines.find((line) => {
      const text = normalize(line);
      return [...text].length >= SNIPPET_COPY_MIN && src.includes(text);
    });
    if (copied !== undefined) {
      problems.push({
        code: "copy-run",
        lineId: scene.lineId,
        message: `${scene.lineId}: コードの場面の行が、元の本文と同じです (「${copied}」)。説明のための短い例に変えてください`,
      });
    }
  }

  let shared = 0;
  for (const gram of lineGrams) if (srcGrams.has(gram)) shared++;
  const copyRatio = lineGrams.size === 0 ? 0 : shared / lineGrams.size;
  if (copyRatio > COPY_NGRAM_MAX_RATIO) {
    problems.push({
      code: "copy-ngram",
      // 作り直しにも添える。重なりの率と直し方だけを書き、元の本文は引用しない
      message: `元の本文と重なる表現が多すぎます (前回の重なり ${(copyRatio * 100).toFixed(0)}%、上限 ${COPY_NGRAM_MAX_RATIO * 100}%)。元の記事・メモの語順と文の作りを避け、数字と固有名詞以外はすべて自分の言葉で言い換える。重なりを ${COPY_NGRAM_TARGET_RATIO * 100}% 以下にする目標で書き直す`,
    });
  }
  return { problems, stats: { copyRatio } };
}

/** 必須の節 (`usecase`・`caveat`) があるか。 */
export function checkRoles(script: Script): CheckProblem[] {
  const problems: CheckProblem[] = [];
  for (const role of ["usecase", "caveat"] as const) {
    if (!script.sections.some((section) => section.role === role)) {
      problems.push({
        code: "missing-role",
        message: `role が ${role} の節が要ります`,
      });
    }
  }
  return problems;
}

/**
 * 強い否定・侮辱の語 (`config/script-policy.json` の `insultTerms`) が、セリフにないか。
 * 声の利用規約が、誹謗中傷や第三者に不快感を与える使い方を禁じているため。
 */
export function checkInsults(script: Script, terms: readonly string[]): CheckProblem[] {
  const problems: CheckProblem[] = [];
  for (const line of scriptLines(script)) {
    const term = findTerm(line.text.normalize("NFKC"), terms);
    if (term) {
      problems.push({
        code: "insult",
        lineId: line.id,
        message: `${line.id}: 強い否定や侮辱の語「${term}」があります。製品・企業・作者・利用者を貶めない、中立な言い方に直してください`,
      });
    }
  }
  return problems;
}

/**
 * 冒頭 (本編の最初の節の最初のセリフと、Shorts の `hook`) が、前置きの語で始まっていないか。
 * 最初の 1 文で価値を言い切るため、挨拶や自己紹介で始まる台本を直させる。
 * 最初の文が問いかけ (「?」で終わる) のときも、答えを言い切っていないので直させる。
 */
export function checkOpening(script: Script, terms: readonly string[]): CheckProblem[] {
  const problems: CheckProblem[] = [];
  const first = script.sections[0]?.lines[0];
  const openings = [first, script.shorts.hook].filter((line) => line !== undefined);
  for (const line of openings) {
    const head = line.text
      .normalize("NFKC")
      .replace(/^[\s「『"'（(]+/u, "")
      .toLowerCase();
    const term = terms.find((t) => head.startsWith(t.normalize("NFKC").toLowerCase()));
    if (term) {
      problems.push({
        code: "preamble",
        lineId: line.id,
        message: `${line.id}: 前置きの語「${term}」で始まっています。結論・意外な事実・数字のどれかで始めてください`,
      });
      continue;
    }
    // 最初の文の終わりの記号が「?」なら、問いかけで始まっている
    if (head.match(/^[^。!?]*\?/u)) {
      problems.push({
        code: "opening-question",
        lineId: line.id,
        message: `${line.id}: 最初の文が問いかけで終わっています。答えを言い切る文にしてください`,
      });
    }
  }
  return problems;
}

/** 字の種類で見る、語の一部になりやすい 3 字の並び (漢字・カタカナ・英数字を含み、ひらがなだけではない) */
const LINK_GRAM = 3;
const LINK_CHAR = /[\p{Script=Han}\p{Script=Katakana}A-Za-z0-9]/u;

/**
 * 冒頭の語が、締めにも入っているか。入るかどうかは、冒頭の文の 3 字の並びで見る。
 * 冒頭に語が取れない (ひらがなだけなど) ときは、見ない (つなぎの検査を外す)。
 */
function sharesLinkGram(hook: string, outro: string): boolean | undefined {
  const hookChars = [...normalize(hook)];
  const grams: string[] = [];
  for (let i = 0; i + LINK_GRAM <= hookChars.length; i++) {
    const gram = hookChars.slice(i, i + LINK_GRAM).join("");
    if (LINK_CHAR.test(gram)) grams.push(gram);
  }
  if (grams.length === 0) return undefined;
  const outroText = normalize(outro);
  return grams.some((gram) => outroText.includes(gram));
}

/**
 * Shorts の最後の `outro` が、冒頭の `hook` につながっているか。
 * 同じ文を繰り返すだけの台本は見どころがないため直させる (`loop-copy`)。
 * 言い回しを変えても、冒頭の語を 1 つも含まない締めは、冒頭に戻っていないため直させる (`loop-unlinked`)。
 */
export function checkLoop(script: Script): CheckProblem[] {
  if (normalize(script.shorts.outro.text) === normalize(script.shorts.hook.text)) {
    return [
      {
        code: "loop-copy",
        lineId: script.shorts.outro.id,
        message: `${script.shorts.outro.id}: 最後の文が冒頭の \`hook\` と同じです。言い回しを変えて、冒頭につながる形にしてください`,
      },
    ];
  }
  if (sharesLinkGram(script.shorts.hook.text, script.shorts.outro.text) === false) {
    return [
      {
        code: "loop-unlinked",
        lineId: script.shorts.outro.id,
        message: `${script.shorts.outro.id}: 最後の文が、冒頭の \`hook\` の語を 1 つも含みません。冒頭の語を使って、冒頭に戻る形にしてください`,
      },
    ];
  }
  return [];
}

/** 語りに出さない語。視聴者には「材料」が何を指すか通じない */
export const FORBIDDEN_VOICE_WORDS = ["材料"] as const;
/** 「分からない」と言う語。数えるのは、この語を含む文 */
export const UNKNOWN_TERMS = [
  "分かりません",
  "わかりません",
  "分からない",
  "わからない",
  "不明",
  "書かれていません",
  "触れられていません",
  "明らかにされていません",
  "公表されていません",
] as const;
/** 推量の語 (言い切れないときの言い方) */
export const HEDGE_TERMS = [
  "と考えられます",
  "かもしれません",
  "と思われます",
  "と見られます",
  "でしょう",
] as const;
/** 分からないと言う文の数の上限 (台本全体) */
export const UNKNOWN_LINES_MAX = 1;
/** 推量・不明の語を含む文が、全体のこの割合を超えたら作り直す */
export const HEDGED_RATIO_MAX = 0.5;
/** Shorts で、要点 (`points`) の場面に使える数の上限。ほかの型が合う文は、その型にする */
export const POINTS_SCENES_MAX = 2;

const includesAny = (text: string, terms: readonly string[]): boolean =>
  terms.some((term) => text.includes(term));

/**
 * 語りの中身の検査。
 * - 「材料」という語を語りに出さない。
 * - 「分からない」と言う文は、台本全体で 1 文まで。
 * - 推量・不明の語を含む文が、半分を超えたら、言い切れる事実で書き直させる。
 */
export function checkVoice(script: Script): CheckProblem[] {
  const problems: CheckProblem[] = [];
  const lines = scriptLines(script);
  for (const line of lines) {
    const word = FORBIDDEN_VOICE_WORDS.find((w) => line.text.includes(w));
    if (word) {
      problems.push({
        code: "material-word",
        lineId: line.id,
        message: `${line.id}: 語りに「${word}」という語があります。視聴者には通じません。分からないことは言わず、「公式の発表では触れられていません」のように言い換えてください`,
      });
    }
  }
  const text = (line: { text: string }) => line.text.normalize("NFKC");
  const unknown = lines.filter((line) => includesAny(text(line), UNKNOWN_TERMS));
  if (unknown.length > UNKNOWN_LINES_MAX) {
    problems.push({
      code: "unknown-lines",
      message: `「分からない」と言う文が ${unknown.length} 文あります (上限 ${UNKNOWN_LINES_MAX} 文)。分からないことを並べず、確かな点だけで構成してください`,
    });
  }
  const hedged = lines.filter((line) =>
    includesAny(text(line), [...UNKNOWN_TERMS, ...HEDGE_TERMS]),
  );
  if (lines.length > 0 && hedged.length / lines.length > HEDGED_RATIO_MAX) {
    problems.push({
      code: "hedged",
      message: `推量・不明の語を含む文が ${hedged.length}/${lines.length} 文で、半分を超えています。「〜と考えられます」「分かりません」だけの文をやめ、題材の具体的な事実を 1 文に 1 つ言い切ってください`,
    });
  }
  return problems;
}

/** Shorts の場面が要点 (`points`) ばかりになっていないか。役割に合う型 (比べる・仕組み・グラフなど) を使わせる */
export function checkScenes(script: Script): CheckProblem[] {
  const points = (script.shorts.scenes ?? []).filter((scene) => scene.component === "points");
  if (points.length <= POINTS_SCENES_MAX) return [];
  return [
    {
      code: "points-heavy",
      message: `Shorts の場面に要点 (points) が ${points.length} 個あります (上限 ${POINTS_SCENES_MAX} 個)。困りごとは前と後・比べる、仕組みは mechanism・積み重ね・手順、効果はグラフ・数字、注意は警告、使い方はコード・ブラウザの枠にしてください`,
    },
  ];
}

/** 台本の検査の設定。 */
export const ScriptPolicy = z.strictObject({
  insultTerms: z.array(z.string().min(1)).default([]),
  /** 冒頭で使わない前置きの語 (挨拶・自己紹介)。省くと検査しない */
  preambleTerms: z.array(z.string().min(1)).optional(),
});
export type ScriptPolicy = z.infer<typeof ScriptPolicy>;

export const DEFAULT_SCRIPT_POLICY_PATH = "config/script-policy.json";

export async function loadScriptPolicy(path: string): Promise<ScriptPolicy> {
  return ScriptPolicy.parse(JSON.parse(await readFile(path, "utf8")));
}

/** 元の本文 (第三者の文章): 選んだ題材の説明と、README・記事の抜粋、リリースの注記、記事の本文。 */
export function topicSource(topic: Topic): string {
  return [
    topic.description ?? "",
    topic.excerpt,
    topic.materials?.latestRelease?.body ?? "",
    topic.materials?.articleBody ?? "",
  ].join("\n");
}

/** 手元のメモの本文 (持ち主自身の文章)。重なりの率には入れず、連続一致だけで見る。 */
export function topicMemo(topic: Topic): string {
  return topic.materials?.memoBody ?? "";
}

/** 題とサムネイルの文字の上限。設定 `script.thumbnailMaxChars` から渡す。 */
export interface TitleLimits {
  thumbnailMaxChars: number;
}

export const DEFAULT_TITLE_LIMITS: TitleLimits = { thumbnailMaxChars: 18 };

/**
 * 固有名詞らしい語: 2 字以上の英数字の並び (製品名・モデル名)、または 3 字以上のカタカナの並び。
 * 字の種類で見るだけの簡単な判定。「AI」のような語も通るので、人の目で見る目安にする。
 */
const PROPER_NOUN = /[A-Za-z0-9][A-Za-z0-9.+-]+|[ァ-ヶー]{3,}/u;

/** 空白を除いた字数 (サムネイルの字数の数え方) */
function visibleLength(text: string): number {
  return [...text.replace(/\s+/gu, "")].length;
}

/** 題に固有名詞らしい語が無いか、サムネイルの文字が無い・長すぎないか。 */
export function checkTitles(script: Script, limits: TitleLimits): CheckProblem[] {
  const problems: CheckProblem[] = [];
  if (!PROPER_NOUN.test(script.metadata.title)) {
    problems.push({
      code: "title-no-name",
      message:
        "動画の題 (metadata.title) に、製品・ツール・モデルの名前が入っていません。固有名詞を前の方に入れてください",
    });
  }
  const thumbnail = script.metadata.thumbnailText;
  if (thumbnail === undefined || thumbnail.trim() === "") {
    problems.push({
      code: "thumbnail-missing",
      message: "サムネイルの文字 (metadata.thumbnailText) を入れてください",
    });
  } else if (visibleLength(thumbnail) > limits.thumbnailMaxChars) {
    problems.push({
      code: "thumbnail-long",
      message: `サムネイルの文字 (${visibleLength(thumbnail)} 字) が上限 ${limits.thumbnailMaxChars} 字を超えています。主役の語句 1 つに縮めてください`,
    });
  }
  return problems;
}

/** 検証を通った台本の検査 (写し・必須の節・侮辱の語・題とサムネイル)。 */
export function checkScript(
  script: Script,
  topic: Topic,
  policy: ScriptPolicy = { insultTerms: [] },
  limits: TitleLimits = DEFAULT_TITLE_LIMITS,
): ScriptCheck {
  const copy = checkCopy(script, topicSource(topic), topicMemo(topic));
  const problems = [
    ...checkRoles(script),
    ...checkInsults(script, policy.insultTerms),
    ...checkOpening(script, policy.preambleTerms ?? []),
    ...checkLoop(script),
    ...checkVoice(script),
    ...checkScenes(script),
    ...checkTitles(script, limits),
    ...copy.problems,
  ];
  return { ok: problems.length === 0, problems, stats: copy.stats };
}
