import {
  CAPTION_CHARS_DEFAULT,
  CAPTION_LINE_CHARS,
  cleanCaption,
  cleanHighlights,
  fallbackCaption,
} from "../render/caption.js";
import { ICON_NAMES, resolveIconName } from "../render/icon-names.js";
import {
  COUNTER_CHIPS_MAX,
  FLOW_KINDS,
  FLOW_LABEL_MAX,
  HOOK_LIT_MAX,
  HOOK_REMOVED_MAX,
  LABEL_MAX,
  NETWORK_FLOWS_MAX,
  NETWORK_GROUP_MAX,
  NETWORK_NODES_MAX,
  NETWORK_NODES_MIN,
  POINTS_MAX,
  POINT_MAX,
  QUESTION_MAX,
  TITLE_MAX,
  SCENE_TYPES,
  Scene,
  pointsFromText,
} from "../render/scene.js";
import { counterProblem } from "./counter-check.js";

/** LLM に見せる、場面の型の説明 (プロンプトに入れる)。`captionChars` はテロップの字数の上限 */
export function sceneGuide(captionChars: number = CAPTION_CHARS_DEFAULT): string {
  return [
    "## Shorts の場面",
    "- `shorts.scenes` に、Shorts で読むセリフ (`hook`・`sectionIds` の節のセリフ・`outro`) の 1 文につき 1 つ、場面を入れる。`lineId` はそのセリフの `id`。",
    "- 場面の型 (`component`) は、内容に合うものを選ぶ: `hook` (つかみ)、`network` (つながりと通信)、`counter` (数字)、`outro` (締め)、`points` (要点。ほかに合う型がないとき)。",
    "- 最初のセリフ (`hook`) は `hook` の型、最後のセリフ (`outro`) は `outro` の型にする。",
    `- アイコンは、次の名前だけで指定する。ここにない名前は使わない: ${ICON_NAMES.join("、")}`,
    `- ラベルは短く (${LABEL_MAX} 字まで)。語りにない固有名詞や数字は入れない。`,
    "- 型ごとのデータ (使う項目だけ入れる):",
    `  - \`hook\`: \`removed\` (消えるもの。${HOOK_REMOVED_MAX} 個まで)、\`lit\` (次々に灯るもの。${HOOK_LIT_MAX} 個まで)。どちらも { icon, label }。例: {"component":"hook","lineId":"h1","removed":[{"icon":"server","label":"専用の設備"}],"lit":[{"icon":"laptop","label":"手元のPC"},{"icon":"smartphone","label":"スマホ"}]}`,
    `  - \`network\`: \`nodes\` (${NETWORK_NODES_MIN}〜${NETWORK_NODES_MAX} 個。先頭が中央、あとは周り。{ icon, label, group: 0〜${NETWORK_GROUP_MAX} の組 })、\`flows\` (${NETWORK_FLOWS_MAX} 本まで。{ from, to, label, kind }。from・to は nodes の番号、label は運ぶもの (${FLOW_LABEL_MAX} 字まで)、kind は ${FLOW_KINDS.join("・")})、\`reject\` (外れたものを弾く場面なら true)、\`merge\` (結果を 1 つに合わせる場面なら true)。例: {"component":"network","lineId":"a1","nodes":[{"icon":"server","label":"中央"},{"icon":"laptop","label":"PC1","group":0},{"icon":"laptop","label":"PC2","group":0}],"flows":[{"from":0,"to":1,"label":"データ","kind":"data"},{"from":2,"to":0,"label":"結果","kind":"result"}],"merge":true}`,
    `  - \`counter\`: \`value\` (数。語りに出てくる量 (人数、件数、倍率、パラメータの数など) だけ。日付・年・版は使わない。語りの数と同じ値にする。例: 「約 6 億 5,800 万」なら 658000000)、\`unit\` (単位。空にしない)、\`chips\` (関連する語。${COUNTER_CHIPS_MAX} 個まで)。例: {"component":"counter","lineId":"c1","value":12,"unit":"倍速い","chips":["Rust 製","単体バイナリ"]}`,
    `  - \`outro\`: \`question\` (視聴者への問いの一文。${QUESTION_MAX} 字まで)。例: {"component":"outro","lineId":"o1","question":"あなたのPCも、参加できますか?"}`,
    `  - \`points\`: \`items\` (要点の語。${POINTS_MAX} 個まで、各 ${POINT_MAX} 字まで)`,
    "- 場面ごとに、画面に出すテロップ `caption` と、その中の光らせる語 `highlights` も入れる。語りの全文は画面に出さない。",
    `  - \`caption\`: 語りの要点を縮めた 1〜2 行。1 行は ${CAPTION_LINE_CHARS} 字前後、合計で ${captionChars} 字まで (空白と改行は数えない)。句読点 (、。) は付けず、区切りは空白か改行。語りの中身と食い違わず、語りにない事実や語を足さない。`,
    "  - `highlights`: `caption` の中の、目立たせたい語 (caption にある文字列そのまま)。0〜2 個。",
    '  - 例 1: 語り「戻ってきた 3 つの差分を比べて、外れたものを捨て、残りを全体のモデルにまとめます。」→ caption「3 つの差分を比べて\n外れ値は捨てる」、highlights ["外れ値は捨てる"]',
    '  - 例 2: 語り「世界中のパソコンが、1 つの大きな AI を一緒に育てます。」→ caption「世界中のPCで\n1 つの AI を育てる」、highlights ["世界中のPC"]',
    '  - 例 3: 語り「あなたのパソコンも、参加してみませんか。」→ caption「あなたのPCも\n参加してみませんか」、highlights ["参加"]',
  ].join("\n");
}

/** JSON モードのプロンプトに足す、使える値の注意 */
export const SCENE_NOTE = `\`shorts.scenes[].component\` は、次のどれかだけです: ${SCENE_TYPES.join("、")}。\`icon\` は、指定の一覧の名前だけです。`;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** `shorts.scenes` の 1 つぶんの、構造化出力のスキーマ。型ごとの項目を 1 つのオブジェクトにまとめる */
const ITEM = {
  type: "object",
  properties: { icon: { type: "string" }, label: { type: "string" } },
  required: ["icon", "label"],
};

const SCENE_JSON_SCHEMA = {
  type: "object",
  properties: {
    lineId: { type: "string" },
    caption: { type: "string" },
    highlights: { type: "array", items: { type: "string" } },
    component: { type: "string", enum: [...SCENE_TYPES] },
    removed: { type: "array", items: ITEM },
    lit: { type: "array", items: ITEM },
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          icon: { type: "string" },
          label: { type: "string" },
          group: { type: "integer" },
        },
        required: ["icon", "label"],
      },
    },
    flows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          from: { type: "integer" },
          to: { type: "integer" },
          label: { type: "string" },
          kind: { type: "string", enum: [...FLOW_KINDS] },
        },
        required: ["from", "to"],
      },
    },
    reject: { type: "boolean" },
    merge: { type: "boolean" },
    value: { type: "number" },
    title: { type: "string" },
    unit: { type: "string" },
    chips: { type: "array", items: { type: "string" } },
    question: { type: "string" },
    items: { type: "array", items: { type: "string" } },
  },
  required: ["lineId", "component"],
};

/**
 * 構造化出力に渡すスキーマの `shorts.scenes` を、型ごとの項目をまとめた 1 つのオブジェクトの配列にする。
 * 判別つきの union (`anyOf`) や、長い `enum` は、API が断ることがあるため使わない。
 * 型ごとの必須の項目と上限は、受け取ったあとの検証 (`normalizeScenes` と Zod) に任せる。
 */
export function withScenes(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = schema["properties"];
  const shorts = isObject(properties) ? properties["shorts"] : undefined;
  if (!isObject(shorts) || !isObject(shorts["properties"])) return schema;
  shorts["properties"]["scenes"] = { type: "array", items: SCENE_JSON_SCHEMA };
  const required = Array.isArray(shorts["required"]) ? (shorts["required"] as string[]) : [];
  if (!required.includes("scenes")) shorts["required"] = [...required, "scenes"];
  return schema;
}

const clip = (text: string, max: number): string => [...text.trim()].slice(0, max).join("");

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function items(value: unknown, max: number): Json[] {
  return Array.isArray(value) ? value.filter(isObject).slice(0, max) : [];
}

const intIn = (value: unknown, max: number): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;

function iconItem(raw: Json): { icon: string; label: string } | undefined {
  const label = clip(str(raw["label"]), LABEL_MAX);
  if (label === "") return undefined;
  return { icon: resolveIconName(str(raw["icon"])), label };
}

/** 場面 1 つを、上限に収まる形にする。作れなければ無し (呼ぶ側が要点にする) */
function repairScene(raw: Json, lineId: string): unknown {
  const component = raw["component"];
  switch (component) {
    case "hook": {
      const removed = items(raw["removed"], HOOK_REMOVED_MAX).flatMap((i) => iconItem(i) ?? []);
      const lit = items(raw["lit"], HOOK_LIT_MAX).flatMap((i) => iconItem(i) ?? []);
      const title = clip(str(raw["title"]), TITLE_MAX);
      return { component, lineId, removed, lit, ...(title === "" ? {} : { title }) };
    }
    case "network": {
      const nodes = items(raw["nodes"], NETWORK_NODES_MAX).flatMap((node) => {
        const base = iconItem(node);
        if (base === undefined) return [];
        const group = intIn(node["group"], NETWORK_GROUP_MAX);
        return [{ ...base, ...(group === undefined ? {} : { group }) }];
      });
      const flows = items(raw["flows"], NETWORK_FLOWS_MAX).flatMap((flow) => {
        const from = intIn(flow["from"], nodes.length - 1);
        const to = intIn(flow["to"], nodes.length - 1);
        if (from === undefined || to === undefined || from === to) return [];
        const label = clip(str(flow["label"]), FLOW_LABEL_MAX);
        const kind = FLOW_KINDS.find((k) => k === flow["kind"]);
        return [
          {
            from,
            to,
            ...(label === "" ? {} : { label }),
            ...(kind === undefined ? {} : { kind }),
          },
        ];
      });
      return {
        component,
        lineId,
        nodes,
        flows,
        ...(raw["reject"] === true ? { reject: true } : {}),
        ...(raw["merge"] === true ? { merge: true } : {}),
      };
    }
    case "counter": {
      const chips = (Array.isArray(raw["chips"]) ? raw["chips"] : [])
        .filter((chip): chip is string => typeof chip === "string")
        .map((chip) => clip(chip, LABEL_MAX))
        .filter((chip) => chip !== "")
        .slice(0, COUNTER_CHIPS_MAX);
      return {
        component,
        lineId,
        value: raw["value"],
        unit: clip(str(raw["unit"]), LABEL_MAX),
        chips,
      };
    }
    case "outro":
      return { component, lineId, question: clip(str(raw["question"]), QUESTION_MAX) };
    case "points": {
      const list = (Array.isArray(raw["items"]) ? raw["items"] : [])
        .filter((item): item is string => typeof item === "string")
        .map((item) => clip(item, POINT_MAX))
        .filter((item) => item !== "")
        .slice(0, POINTS_MAX);
      return { component, lineId, items: list };
    }
    default:
      return undefined;
  }
}

export interface NormalizedScenes {
  value: unknown;
  /** 直した・要点に替えた場面の警告 */
  warnings: string[];
}

/**
 * 台本の JSON (検証の前) の `shorts.scenes` を、使える形にする。
 * - Shorts のセリフにない `lineId`、重なった `lineId` の場面は外す。
 * - ラベルの字数・個数を上限に収め、一覧にないアイコンは予備のアイコンにし、範囲外の流れは外す。
 * - それでも型の決まりを満たさない場面は、そのセリフから作った要点 (`points`) にする。
 * 検証には落とさず、警告を返す。
 */
export function normalizeScenes(
  raw: unknown,
  options: { captionChars?: number } = {},
): NormalizedScenes {
  const captionChars = options.captionChars ?? CAPTION_CHARS_DEFAULT;
  const warnings: string[] = [];
  if (!isObject(raw) || !isObject(raw["shorts"])) return { value: raw, warnings };
  const shorts = raw["shorts"];
  if (!Array.isArray(shorts["scenes"])) {
    if (shorts["scenes"] === undefined) return { value: raw, warnings };
    warnings.push("shorts.scenes: 配列ではないので外しました");
    const rest = Object.fromEntries(Object.entries(shorts).filter(([key]) => key !== "scenes"));
    return { value: { ...raw, shorts: rest }, warnings };
  }

  // Shorts で読むセリフの id と本文
  const texts = new Map<string, { text: string; heading?: string }>();
  const addLine = (line: unknown, heading?: string) => {
    if (isObject(line) && typeof line["id"] === "string") {
      texts.set(line["id"], {
        text: str(line["text"]),
        ...(heading === undefined ? {} : { heading }),
      });
    }
  };
  addLine(shorts["hook"]);
  addLine(shorts["outro"]);
  const chosen = new Set(Array.isArray(shorts["sectionIds"]) ? shorts["sectionIds"] : []);
  for (const section of Array.isArray(raw["sections"]) ? raw["sections"] : []) {
    if (!isObject(section) || !chosen.has(section["id"])) continue;
    const heading = typeof section["heading"] === "string" ? section["heading"] : undefined;
    for (const line of Array.isArray(section["lines"]) ? section["lines"] : [])
      addLine(line, heading);
  }

  const seen = new Set<string>();
  const scenes: unknown[] = [];
  (shorts["scenes"] as unknown[]).forEach((scene, index) => {
    const at = `shorts.scenes.${index}`;
    if (!isObject(scene) || typeof scene["lineId"] !== "string") {
      warnings.push(`${at}: lineId がないので外しました`);
      return;
    }
    const lineId = scene["lineId"];
    const line = texts.get(lineId);
    if (line === undefined) {
      warnings.push(`${at}: Shorts のセリフにない lineId (${lineId}) なので外しました`);
      return;
    }
    if (seen.has(lineId)) {
      warnings.push(`${at}: lineId (${lineId}) が重なっているので外しました`);
      return;
    }
    seen.add(lineId);
    // テロップ: 検査に通らなければ、語りの文から機械的に作る
    const given = str(scene["caption"]);
    const cleaned = cleanCaption(given, line.text, captionChars);
    if (cleaned === undefined) {
      warnings.push(
        `${at}: テロップ${given === "" ? "がない" : "が決まりを満たさない"}ので、語りの文から作りました`,
      );
    }
    const caption = cleaned ?? fallbackCaption(line.text, captionChars);
    const highlights = cleanHighlights(
      caption,
      Array.isArray(scene["highlights"])
        ? (scene["highlights"] as unknown[]).filter((w): w is string => typeof w === "string")
        : [],
    );
    const extra = { caption, ...(highlights.length === 0 ? {} : { highlights }) };
    const repaired = repairScene(scene, lineId);
    if (repaired !== undefined) Object.assign(repaired as Json, extra);
    let reason = `場面 (${JSON.stringify(scene["component"])}) の決まりを満たさない`;
    if (repaired !== undefined && Scene.safeParse(repaired).success) {
      const counter = repaired as Json;
      const problem =
        counter["component"] === "counter"
          ? counterProblem(
              {
                value: counter["value"] as number,
                unit: counter["unit"] as string,
                chips: counter["chips"] as string[],
              },
              line.text,
            )
          : undefined;
      if (problem === undefined) {
        scenes.push(repaired);
        return;
      }
      reason = `数字の場面 (${String(counter["value"])}): ${problem}`;
    }
    warnings.push(`${at}: ${reason}ので、要点に替えました`);
    scenes.push({
      component: "points",
      lineId,
      items: pointsFromText(line.text, line.heading),
      ...extra,
    });
  });
  return { value: { ...raw, shorts: { ...shorts, scenes } }, warnings };
}
