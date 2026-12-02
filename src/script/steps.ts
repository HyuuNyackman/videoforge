import { z } from "zod";
import { Script, scriptJsonSchema, SectionRole } from "../core/script-schema.js";
import { MATERIAL_IDS, type MaterialId } from "./materials.js";

// 台本を作る段階ごとの出力の形。
// 事実の一覧 → 構成 → 台本 (下書き) → 見直し (指摘と直した台本) の順に、前の出力を次の入力にする。

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "英数字・`_`・`-` だけ (40 字まで)");

/** (1) 材料から抜き出した事実。`source` は材料の種類、`evidence` は材料のどこからかの目印 (見出し・語句) */
export const Fact = z.object({
  id: Id,
  text: z.string().min(1).max(240),
  source: z.enum(MATERIAL_IDS),
  evidence: z.string().min(1).max(160),
});
export type Fact = z.infer<typeof Fact>;

export const FactList = z.object({ facts: z.array(Fact).min(3).max(40) });
export type FactList = z.infer<typeof FactList>;

/**
 * (2) 決まった構成の節の型。この順に必ず入れる。台本の節の種類 (`role`) との対応は `BEAT_ROLE`。
 * `summary` だけは任意で、あれば最後に 1 つ。
 */
export const Beat = z.enum([
  "whatsNew",
  "whyNotable",
  "how",
  "example",
  "difference",
  "caveat",
  "summary",
]);
export type Beat = z.infer<typeof Beat>;

export const REQUIRED_BEATS: readonly Beat[] = [
  "whatsNew",
  "whyNotable",
  "how",
  "example",
  "difference",
  "caveat",
];

export const BEAT_LABEL: Record<Beat, string> = {
  whatsNew: "何が新しいか",
  whyNotable: "なぜ注目か",
  how: "仕組み (どう動くか)",
  example: "具体的な使いどころ・例",
  difference: "ほかとの違い",
  caveat: "注意点・限界",
  summary: "まとめ (任意)",
};

/** 構成の節の型と、台本の節の種類 (`SectionRole`) の対応 */
export const BEAT_ROLE: Record<Beat, z.infer<typeof SectionRole>> = {
  whatsNew: "hook",
  whyNotable: "overview",
  how: "detail",
  example: "usecase",
  difference: "detail",
  caveat: "caveat",
  summary: "summary",
};

export const OutlineSection = z.object({
  id: Id,
  beat: Beat,
  heading: z.string().min(1).max(30),
  /** この節で使う事実の id */
  factIds: z.array(Id).max(12),
  /** この節で話す要点 (材料にない推測は、推測と書く) */
  points: z.array(z.string().min(1).max(160)).min(1).max(6),
});

export const Outline = z.object({ sections: z.array(OutlineSection).min(6).max(7) });
export type Outline = z.infer<typeof Outline>;

/** 材料に根拠を置きにくいので、事実の id が空でもよい節 (材料にない、と書く) */
const MAY_HAVE_NO_FACTS: readonly Beat[] = ["difference", "caveat"];

/** 構成の問題 (空なら通る)。節の型がそろい、順に並び、事実の id が実在することを見る。 */
export function checkOutline(outline: Outline, facts: FactList): string[] {
  const problems: string[] = [];
  const beats = outline.sections.map((s) => s.beat);
  const body = beats.at(-1) === "summary" ? beats.slice(0, -1) : beats;
  if (body.length !== REQUIRED_BEATS.length || body.some((beat, i) => beat !== REQUIRED_BEATS[i])) {
    problems.push(
      `節の型は、この順に 1 つずつそろえてください: ${REQUIRED_BEATS.join(" → ")} (任意で最後に summary)。今: ${beats.join(" → ")}`,
    );
  }
  const ids = new Set<string>();
  const factIds = new Set(facts.facts.map((fact) => fact.id));
  for (const section of outline.sections) {
    if (ids.has(section.id)) problems.push(`節の id が重なっています: ${section.id}`);
    ids.add(section.id);
    for (const id of section.factIds) {
      if (!factIds.has(id)) problems.push(`${section.id}: 事実の一覧にない id です: ${id}`);
    }
    if (
      section.factIds.length === 0 &&
      section.beat !== "summary" &&
      !MAY_HAVE_NO_FACTS.includes(section.beat)
    ) {
      problems.push(
        `${section.id}: ${BEAT_LABEL[section.beat]}の節には、事実を 1 つ以上選んでください`,
      );
    }
  }
  return problems;
}

/** 事実の一覧の問題。材料にない種類を `source` にしていないこと、id が重ならないこと。 */
export function checkFacts(list: FactList, present: readonly MaterialId[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const fact of list.facts) {
    if (ids.has(fact.id)) problems.push(`事実の id が重なっています: ${fact.id}`);
    ids.add(fact.id);
    if (!present.includes(fact.source)) {
      problems.push(
        `${fact.id}: 材料にない種類 (${fact.source}) を出典にしています。あるのは ${present.join("、")} だけです`,
      );
    }
  }
  return problems;
}

/** 書いた台本が、構成の節の型と順に合っているか (節の数と、節の種類の並び) */
export function checkStructure(script: Script, outline: Outline): string[] {
  const expected = outline.sections.map((section) => BEAT_ROLE[section.beat]);
  const actual = script.sections.map((section) => section.role);
  if (expected.length === actual.length && expected.every((role, i) => role === actual[i])) {
    return [];
  }
  return [
    `節の並びが構成と違います。構成どおり ${expected.length} 節、role は ${expected.join(" → ")} の順にしてください。今: ${actual.join(" → ")}`,
  ];
}

/** (4) 見直しの指摘の種類 */
export const FindingKind = z.enum([
  "unsupported-number",
  "unsupported-name",
  "unsupported-claim",
  "speculation",
  "thin",
  "other",
]);

export const Finding = z.object({
  kind: FindingKind,
  /** 節の id かセリフの id */
  where: z.string().min(1),
  note: z.string().min(1).max(240),
});
export type Finding = z.infer<typeof Finding>;

/** 見直しの出力: 指摘と、直した台本全体 */
export const Review = z.object({
  findings: z.array(Finding).max(30),
  script: Script,
});
export type Review = z.infer<typeof Review>;

const toJson = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema) as Record<string, unknown>;

export const factListJsonSchema = (): Record<string, unknown> => toJson(FactList);
export const outlineJsonSchema = (): Record<string, unknown> => toJson(Outline);

/** 見直しの出力の JSON スキーマ。`script` は台本のスキーマをそのまま入れる */
export function reviewJsonSchema(): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      findings: toJson(Review.shape.findings) as Record<string, unknown>,
      script: scriptJsonSchema(),
    },
    required: ["findings", "script"],
  };
}
