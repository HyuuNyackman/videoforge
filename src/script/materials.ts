import { ARTICLE_BODY_MAX_CHARS_LIMIT } from "../core/config.js";
import type { Topic } from "../core/types.js";

/** 材料の種類。事実の一覧の `source` に使う (どの材料から来た事実か) */
export const MATERIAL_IDS = [
  "description",
  "excerpt",
  "release",
  "languages",
  "structure",
  "license",
  "article",
  "memo",
  "meta",
] as const;
export type MaterialId = (typeof MATERIAL_IDS)[number];

export interface MaterialSection {
  id: MaterialId;
  /** プロンプトに出す名前 */
  label: string;
  text: string;
}

/** 1 つの材料をプロンプトに入れる長さの上限 (文字数) */
export const MATERIAL_MAX_CHARS = 6000;

/** 手元のメモの本文をプロンプトに入れる長さの上限 (文字数) */
export const MEMO_BODY_MAX_CHARS = 8000;

const clip = (text: string, max = MATERIAL_MAX_CHARS): string => [...text].slice(0, max).join("");

/** 題材 (`topic.json`) から、台本の材料を種類ごとに取り出す。ないものは出さない。 */
export function materialSections(topic: Topic): MaterialSection[] {
  const sections: MaterialSection[] = [];
  const add = (id: MaterialId, label: string, text: string | undefined, max?: number) => {
    if (text && text.trim()) sections.push({ id, label, text: clip(text.trim(), max) });
  };
  const meta = [
    `題名: ${topic.title}`,
    `種類: ${topic.kind}`,
    ...(topic.stars !== undefined ? [`星: ${topic.stars}`] : []),
    ...(topic.starsGain !== undefined ? [`前日からの星の増え: ${topic.starsGain}`] : []),
    ...(topic.language ? [`言語: ${topic.language}`] : []),
    ...(topic.publishedAt ? [`公開日: ${topic.publishedAt.slice(0, 10)}`] : []),
  ];
  add("meta", "基本の情報", meta.join("\n"));
  add("description", "説明", topic.description);
  add("excerpt", "本文の抜粋 (README・記事)", topic.excerpt);
  const release = topic.materials?.latestRelease;
  if (release) {
    add(
      "release",
      "最新のリリースの注記",
      [
        `タグ: ${release.tag}`,
        ...(release.name ? [`名前: ${release.name}`] : []),
        ...(release.publishedAt ? [`日付: ${release.publishedAt.slice(0, 10)}`] : []),
        release.body,
      ].join("\n"),
    );
  }
  const languages = topic.materials?.languages;
  if (languages && languages.length > 0) {
    add(
      "languages",
      "主な言語 (コードの量の割合)",
      languages.map((l) => `${l.name} ${l.percent}%`).join("、"),
    );
  }
  const entries = topic.materials?.topLevelEntries;
  if (entries && entries.length > 0)
    add("structure", "最上位のディレクトリ・ファイル", entries.join("\n"));
  add("license", "ライセンス", topic.license);
  // 記事の本文の長さは、取るときに設定の上限で絞っている
  add("article", "記事の本文", topic.materials?.articleBody, ARTICLE_BODY_MAX_CHARS_LIMIT);
  add(
    "memo",
    "手元のメモ (持ち主が試したときの記録。そのまま読み上げず、言い換えて使う)",
    topic.materials?.memoBody,
    MEMO_BODY_MAX_CHARS,
  );
  return sections;
}

/** プロンプトに入れる、材料の本文。`[id] 名前` の見出しで区切る。 */
export function renderMaterials(topic: Topic): string {
  return materialSections(topic)
    .map((section) => `[${section.id}] ${section.label}\n${section.text}`)
    .join("\n\n");
}

/** 材料のうち、この題材にあるものの id */
export function presentMaterialIds(topic: Topic): MaterialId[] {
  return materialSections(topic).map((section) => section.id);
}

/**
 * 文中の数字 (全角は半角にし、桁の区切りのカンマは外す)。
 * 1 桁の整数は、「3 つの」のような数え方に多いので除く。2 桁以上の整数と小数だけを返す。
 */
export function significantNumbers(text: string): string[] {
  const normalized = text.normalize("NFKC").replace(/(?<=\d),(?=\d{3})/g, "");
  const found = normalized.match(/\d+(?:\.\d+)?/g) ?? [];
  return found.filter((n) => n.includes(".") || n.length >= 2);
}

/**
 * 台本のセリフにあって、材料のどこにもない数字。材料にない数字の疑いを、見直しの段階に渡すための目安。
 * (「約 2 万」のような言い換えは拾えない。確かめるのは見直しの段階の LLM で、これは足がかり)
 */
export function ungroundedNumbers(topic: Topic, lines: readonly { text: string }[]): string[] {
  const known = new Set(
    materialSections(topic).flatMap((section) => significantNumbers(section.text)),
  );
  const out = new Set<string>();
  for (const line of lines) {
    for (const n of significantNumbers(line.text)) {
      // 材料の数字と、小数点以下の 0 の違いだけなら同じとみなす
      if (!known.has(n) && !known.has(String(Number(n)))) out.add(n);
    }
  }
  return [...out];
}

/** 題材の材料のうち、語れる中身の量 (文字数)。基本の情報・言語・構成・ライセンスは含めない */
export function materialChars(topic: Topic): number {
  const contentIds = new Set<MaterialId>(["description", "excerpt", "release", "article", "memo"]);
  return materialSections(topic)
    .filter((section) => contentIds.has(section.id))
    .reduce((sum, section) => sum + [...section.text].length, 0);
}

/** 材料の量が足りず、台本を作らなかったときの誤り。別の題材で作り直す合図になる */
export class ThinMaterialError extends Error {
  constructor(
    readonly chars: number,
    readonly minChars: number,
  ) {
    super(`題材の材料が少なすぎます (${chars} 字、必要 ${minChars} 字)。別の題材を選んでください`);
    this.name = "ThinMaterialError";
  }
}
