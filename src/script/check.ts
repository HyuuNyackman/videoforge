import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Script } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import { BEFORE_AFTER_RATIO_MAX, BEFORE_AFTER_SLACK } from "../render/scene.js";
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
    | "points-heavy"
    | "counter-standalone"
    | "stack-misuse"
    | "beforeafter-unbalanced"
    | "shorts-too-long"
    | "scenes-count"
    | "hook-announce-only";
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
        lineId: scene.lineIds[0]!,
        message: `${scene.lineIds[0]}: コードの場面の行が、元の本文と同じです (「${copied}」)。説明のための短い例に変えてください`,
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
/** Shorts で、要点 (`points`) の場面に使える数の上限。ほかの型が合う文は、その型にする。メリット列挙があれば 0 */
export const POINTS_SCENES_MAX = 1;
/** Shorts で、数字 (`counter`) の場面を単独で使える数の上限 (数が主役の題材のとき)。メリット列挙があれば 0 */
export const COUNTER_SCENES_MAX = 1;
/** Shorts で、積み重ね (`stack`) の場面に使える数の上限 (層が主題のときだけ)。前と後があれば 0 */
export const STACK_SCENES_MAX = 1;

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

/** 前と後の行の、前と後の字数が離れすぎていないか。長いほうが短いほうの規定の倍率まで (差が少ない字数なら問わない) */
export function beforeAfterBalanced(before: string, after: string): boolean {
  const a = [...before.trim()].length;
  const b = [...after.trim()].length;
  const long = Math.max(a, b);
  const short = Math.min(a, b);
  return long - short <= BEFORE_AFTER_SLACK || long <= short * BEFORE_AFTER_RATIO_MAX;
}

/**
 * Shorts の場面の使い分けの検査。役割に合う型 (前と後・メリット列挙・比べる・仕組みなど) を使わせる。
 * - 要点 (`points`) は、1 本に最大 1 回 (`POINTS_SCENES_MAX`)。メリット列挙があれば使わない。
 * - 数字 (`counter`) は、単独では 1 本に最大 1 回 (`COUNTER_SCENES_MAX`。数が主役の題材のとき)。メリット列挙があれば、数は項目に入れる。
 * - 積み重ね (`stack`) は、層が主題のときだけ (1 本に最大 1 回)。前と後があれば使わない。
 * - 前と後は、前と後の字数をそろえる。
 */
export function checkScenes(script: Script): CheckProblem[] {
  const scenes = script.shorts.scenes ?? [];
  const of = (component: string) => scenes.filter((scene) => scene.component === component);
  const hasBenefits = of("benefits").length > 0;
  const problems: CheckProblem[] = [];

  const points = of("points");
  const pointsMax = hasBenefits ? 0 : POINTS_SCENES_MAX;
  if (points.length > pointsMax) {
    problems.push({
      code: "points-heavy",
      message: `Shorts の場面に要点 (points) が ${points.length} 個あります (上限 ${pointsMax} 個${hasBenefits ? "。メリット列挙があるので使いません" : ""})。困りごと・今までは前と後・比べる、仕組みは mechanism・手順、変わった点・利点はメリット列挙、注意は警告、使い方はコード・ブラウザの枠にしてください`,
    });
  }

  const counters = of("counter");
  const countersMax = hasBenefits ? 0 : COUNTER_SCENES_MAX;
  if (counters.length > countersMax) {
    problems.push({
      code: "counter-standalone",
      ...(counters[0] === undefined ? {} : { lineId: counters[0].lineIds[0]! }),
      message: `数字 (counter) の場面が ${counters.length} 個あります (上限 ${countersMax} 個${hasBenefits ? "。メリット列挙があるので、数は項目の stat に入れます" : "。数が主役の題材のときだけ使います"})。数を含む利点は、メリット列挙の項目の数 (stat) にしてください`,
    });
  }

  const stacks = of("stack");
  const stacksMax = of("beforeafter").length > 0 ? 0 : STACK_SCENES_MAX;
  if (stacks.length > stacksMax) {
    problems.push({
      code: "stack-misuse",
      ...(stacks[0] === undefined ? {} : { lineId: stacks[0].lineIds[0]! }),
      message: `積み重ね (stack) の場面が ${stacks.length} 個あります (上限 ${stacksMax} 個。層が主題のときだけ使い、前と後で足りるときは使いません)。前と後・メリット列挙・仕組みに替えてください`,
    });
  }

  for (const scene of scenes) {
    if (scene.component !== "beforeafter") continue;
    const bad = scene.rows.find((row) => !beforeAfterBalanced(row.before, row.after));
    if (bad !== undefined) {
      problems.push({
        code: "beforeafter-unbalanced",
        lineId: scene.lineIds[0]!,
        message: `${scene.lineIds[0]}: 前と後の字数が離れています (「${bad.before}」と「${bad.after}」)。長いほうが短いほうの ${BEFORE_AFTER_RATIO_MAX} 倍以内 (差が ${BEFORE_AFTER_SLACK} 字以内でもよい) になるよう、長いほうを短く言い換えてください`,
      });
    }
  }
  return problems;
}

/** Shorts の場面の数 (1 つの場面が 2〜4 文にまたがり、画面の切り替えを数秒ごとにしない) */
export const SCENES_MIN = 4;
export const SCENES_MAX = 6;

/** Shorts で語るセリフ (つかみ・選んだ節・締め) を、語りの順に並べる */
export function shortsLines(script: Script): { id: string; text: string }[] {
  return [
    script.shorts.hook,
    ...script.sections
      .filter((section) => script.shorts.sectionIds.includes(section.id))
      .flatMap((section) => section.lines),
    script.shorts.outro,
  ];
}

/** 「何が起きたか」だけを言う語。つかみの 1 文目がこれだけで終わると、得られることが伝わらない */
export const ANNOUNCE_TERMS = ["一般提供", "発表", "リリース", "公開", "登場", "提供開始"] as const;
/** 得られること (楽になる・減る・できる) を言う語 */
export const BENEFIT_TERMS = [
  "で済",
  "だけで",
  "ずに",
  "なくて",
  "不要",
  "楽",
  "簡単",
  "速く",
  "早く",
  "減",
  "できる",
  "できます",
  "になる",
  "なります",
  "使える",
  "使えます",
  "1 つ",
  "ひとつ",
  "一つ",
] as const;

/** 文末から、最初の文 (。！？まで) を取り出す */
function firstSentence(text: string): string {
  const end = text.search(/[。！？!?]/u);
  return (end < 0 ? text : text.slice(0, end)).normalize("NFKC");
}

/**
 * Shorts の形の検査。
 * - 語りの字数が上限 (1 分に収まる字数) を超えない (`limits.shortsMaxChars` があるとき)。
 * - 場面は 4〜6 個 (場面があるとき)。
 * - つかみの 1 文目が、「〜が一般提供に」のような出来事だけで終わらず、得られることを言う。
 */
export function checkShorts(script: Script, limits: TitleLimits): CheckProblem[] {
  const problems: CheckProblem[] = [];
  const chars = shortsLines(script).reduce((n, line) => n + [...line.text].length, 0);
  if (limits.shortsMaxChars !== undefined && chars > limits.shortsMaxChars) {
    problems.push({
      code: "shorts-too-long",
      message: `Shorts の語りが ${chars} 字で、上限 ${limits.shortsMaxChars} 字 (1 分に収まる長さ) を超えています。節のセリフを減らすか、短くしてください`,
    });
  }
  const scenes = script.shorts.scenes;
  if (scenes !== undefined && (scenes.length < SCENES_MIN || scenes.length > SCENES_MAX)) {
    problems.push({
      code: "scenes-count",
      message: `Shorts の場面が ${scenes.length} 個です (${SCENES_MIN}〜${SCENES_MAX} 個にしてください)。1 つの場面を、続く 2〜4 文にまたがらせてください`,
    });
  }
  const opening = firstSentence(script.shorts.hook.text);
  if (
    ANNOUNCE_TERMS.some((term) => opening.includes(term)) &&
    !BENEFIT_TERMS.some((term) => opening.includes(term))
  ) {
    problems.push({
      code: "hook-announce-only",
      lineId: script.shorts.hook.id,
      message: `${script.shorts.hook.id}: つかみの 1 文目が、出来事 (「一般提供」「発表」など) だけです。「〜で、〜が 1 つで済みます」のように、だれが・何が楽になるかを平易な言葉で言い切り、出来事は説明の文に回してください`,
    });
  }
  return problems;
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
  /** Shorts で話す字数の上限 (つかみ・節のセリフ・締めの合計)。省くと見ない */
  shortsMaxChars?: number;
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
    ...checkShorts(script, limits),
    ...checkTitles(script, limits),
    ...copy.problems,
  ];
  return { ok: problems.length === 0, problems, stats: copy.stats };
}

/** 作り直しに添える誤りの並び (先に直すと、あとの誤りも減るもの順) */
const PROBLEM_PRIORITY: readonly string[] = [
  "shorts-too-long",
  "scenes-count",
  "hook-announce-only",
  "points-heavy",
  "counter-standalone",
  "stack-misuse",
  "beforeafter-unbalanced",
];

/**
 * 検査の誤りを、作り直しに添える文にする。同じ種類 (`code`) の誤りは 1 つの文にまとめ、
 * 2 件目からは場所 (セリフの id) だけを足す。作り直しに添えられる件数には上限があるので、
 * 同じ規則の違反で枠を使い切らず、1 回の作り直しで全部の規則を守れるようにする。
 * 構造に関わる誤りを先に、そのほかは検査の順に並べる。
 */
export function summarizeProblems(problems: readonly CheckProblem[]): string[] {
  const groups = new Map<string, CheckProblem[]>();
  for (const problem of problems) {
    const list = groups.get(problem.code) ?? [];
    list.push(problem);
    groups.set(problem.code, list);
  }
  const rank = (code: string): number => {
    const i = PROBLEM_PRIORITY.indexOf(code);
    return i < 0 ? PROBLEM_PRIORITY.length : i;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([, list]) => {
      const [first, ...rest] = list;
      if (first === undefined) return "";
      const where = rest.flatMap((problem) =>
        problem.lineId === undefined ? [] : [problem.lineId],
      );
      return where.length === 0
        ? first.message
        : `${first.message} (同じ誤りが ${where.join("、")} にもあります。すべて直してください)`;
    })
    .filter((message) => message !== "");
}
