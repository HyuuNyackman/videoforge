import { Visual } from "../core/script-schema.js";

/** 画面の部品の名前 (`Visual` の判別の値)。LLM に使える値として見せる */
export const VISUAL_COMPONENTS: readonly string[] = Visual.options.map(
  (option) => option.shape.component.value,
);

/** JSON モードのプロンプトに足す、使える値の注意 */
export const VISUAL_COMPONENT_NOTE = `各節の \`visual.component\` は、次のどれかだけです: ${VISUAL_COMPONENTS.join("、")}。これ以外の値は使いません。`;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * 構造化出力に渡すスキーマの `sections[].visual` を、`component` の `enum` を持つ 1 つのオブジェクトにする。
 * 判別つきの union (`anyOf`) だと、小さなモデルが部品の名前を守らないことがあるため、
 * 名前は `enum` で縛り、部品ごとの必須の項目は受け取ったあとの検証 (Zod) に任せる。
 */
export function withVisualComponentEnum(schema: Record<string, unknown>): Record<string, unknown> {
  const sections = (schema["properties"] as Json | undefined)?.["sections"];
  const section = isObject(sections) ? sections["items"] : undefined;
  const properties = isObject(section) ? (section["properties"] as Json | undefined) : undefined;
  const visual = properties?.["visual"];
  if (!isObject(visual) || !Array.isArray(visual["anyOf"])) return schema;

  const merged: Json = {};
  for (const branch of visual["anyOf"]) {
    if (!isObject(branch) || !isObject(branch["properties"])) continue;
    for (const [name, value] of Object.entries(branch["properties"])) {
      if (name !== "component" && merged[name] === undefined) merged[name] = value;
    }
  }
  properties!["visual"] = {
    type: "object",
    properties: { component: { type: "string", enum: [...VISUAL_COMPONENTS] }, ...merged },
    required: ["component"],
  };
  return schema;
}

const BULLET_MAX_CHARS = 40;
const BULLET_MAX_ITEMS = 5;

const clip = (text: string): string => [...text].slice(0, BULLET_MAX_CHARS).join("");

/** その節の本文から、箇条書きを作る (2〜5 個、各 40 字まで) */
function bulletsFromSection(section: Json): string[] {
  const lines = Array.isArray(section["lines"]) ? (section["lines"] as unknown[]) : [];
  const texts = lines
    .map((line) => (isObject(line) && typeof line["text"] === "string" ? line["text"] : ""))
    .filter((text) => text !== "");
  // 1 文が長いときは、句点で分けた短い文を使う
  const pieces = texts.flatMap((text) =>
    text.split(/(?<=[。！？])/).filter((p) => p.trim() !== ""),
  );
  const items = (pieces.length >= 2 ? pieces : texts).map((text) => clip(text.trim()));
  if (typeof section["heading"] === "string" && section["heading"] !== "") {
    while (items.length < 2) items.unshift(clip(section["heading"]));
  }
  while (items.length < 2) items.push("詳しくは本編で");
  return items.slice(0, BULLET_MAX_ITEMS);
}

export interface NormalizedVisuals {
  value: unknown;
  /** 部品を `bullets` に置き換えたときの警告 */
  warnings: string[];
}

/**
 * 台本の JSON (検証の前) の、画面の部品 (`visual`) の誤りを、`bullets` に置き換える。
 * 部品がない・知らない `component`・部品ごとの必須の項目の欠けや上限超え、のどれでも、台本全体は落とさない。
 * `items` が使えるなら使い、なければ節の本文から箇条書きを作る。置き換えたこと (どの節か・理由) を警告で返す。
 */
export function normalizeVisuals(raw: unknown): NormalizedVisuals {
  const warnings: string[] = [];
  if (!isObject(raw) || !Array.isArray(raw["sections"])) return { value: raw, warnings };
  const sections = raw["sections"].map((section: unknown, index: number) => {
    if (!isObject(section)) return section;
    const at = `sections.${index}.visual`;
    const visual = section["visual"];
    let reason: string;
    if (!isObject(visual)) {
      reason = "部品の指定がない";
    } else {
      const component = visual["component"];
      if (typeof component !== "string" || !VISUAL_COMPONENTS.includes(component)) {
        reason = `知らない component (${JSON.stringify(component)})`;
      } else {
        const parsed = Visual.safeParse(visual);
        if (parsed.success) return section;
        const issue = parsed.error.issues[0];
        const path = issue?.path.join(".") ?? "";
        reason = `${component} の ${path === "" ? "形" : path} が決まりを満たさない (${issue?.message ?? ""})`;
      }
    }
    const given =
      isObject(visual) && Array.isArray(visual["items"])
        ? (visual["items"] as unknown[]).filter((item): item is string => typeof item === "string")
        : [];
    const items =
      given.length >= 2 ? given.slice(0, BULLET_MAX_ITEMS).map(clip) : bulletsFromSection(section);
    warnings.push(`${at}: ${reason}ので、bullets に置き換えました`);
    return { ...section, visual: { component: "bullets", items } };
  });
  return { value: { ...raw, sections }, warnings };
}
