import { shortsTargetChars } from "../core/config.js";
import { Script, scriptJsonSchema } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import { toLlmJsonSchema, type LlmClient } from "../llm/index.js";
import type { PronunciationDictionary, PronunciationReport } from "../speech/dictionary/index.js";
import {
  DEFAULT_TITLE_LIMITS,
  checkScript,
  summarizeProblems,
  type ScriptCheck,
  type ScriptPolicy,
  type TitleLimits,
} from "./check.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";
import {
  QuotaExhaustedError,
  ScriptGenerationError,
  parseJsonText,
  runLlmStage,
  type RetryRecord,
} from "./llm-stage.js";
import { PROMPT_VERSION, SYSTEM_PROMPT, buildPrompt } from "./prompt.js";
import { checkStructure, type FactList, type Outline } from "./steps.js";
import { normalizeScenes, SCENE_NOTE, withScenes } from "./scene.js";
import { normalizeVisuals, VISUAL_COMPONENT_NOTE, withVisualComponentEnum } from "./visual.js";

export { QuotaExhaustedError, ScriptGenerationError };

export interface GenerateScriptOptions {
  /** 使う順 (設定のモデルの順)。一時的な失敗のやり直しは、クライアントの側で済んでいる。前のものが失敗したら次へ回す */
  clients: readonly LlmClient[];
  /** 段ごとの使う順。書いていない段は `clients` を使う (台本を段階に分けて作るときだけ見る) */
  stageClients?: Partial<Record<"facts" | "outline" | "write" | "review", readonly LlmClient[]>>;
  topic: Topic;
  dictionary: PronunciationDictionary;
  /** 台本の検査の設定 (侮辱の語)。省くと語の検査はしない */
  policy?: ScriptPolicy;
  /** Shorts の目標の長さ (ミリ秒) と話す速さ (文字/秒)。省くと設定の既定 (50 秒・5 文字/秒) */
  shorts?: { targetMs: number; charsPerSecond: number };
  /** 1 文の長さの目安 (字数)。省くとプロンプトの既定 */
  sentenceChars?: number;
  /** 画面のテロップの字数の上限。省くと既定 */
  captionChars?: number;
  /** サムネイルの文字の目安 (字数)。省くとプロンプトの既定 */
  thumbnailChars?: number;
  /** 題とサムネイルの文字の上限。省くと既定 */
  titleLimits?: TitleLimits;
  /** 事実の一覧と構成。あれば、その節の並びで書かせ、並びが合うかも検査する */
  facts?: FactList;
  outline?: Outline;
  log?: (message: string) => void;
}

export interface GeneratedScript {
  script: Script;
  check: ScriptCheck;
  report: PronunciationReport;
  /** 台本を出したクライアントとモデル */
  client: string;
  model: string;
  /** 台本を出したクライアントの、`clients` の中の位置 */
  clientIndex: number;
  /** 全部で LLM を呼んだ回数 */
  attempts: number;
  /** 同じモデルに誤りを添えて作り直させた記録 (手元の `claude -p` だけ。なければ省く) */
  retries?: RetryRecord[];
  promptVersion: string;
  /** 検証の前に直したこと (知らない画面の部品を `bullets` にした、など) */
  warnings: string[];
}

export type Attempt =
  | { ok: true; script: Script; check: ScriptCheck; warnings: string[] }
  | { ok: false; problems: string[] };

/**
 * 形式の誤りを、場所の添字 (`sections.2.lines.3`) をそろえて、同じ内容の誤りを 1 つにまとめる。
 * 件数の上限で、同じ誤りが枠を使い切らないようにする。
 */
export function groupSchemaIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string[] {
  const groups = new Map<string, { first: string; count: number }>();
  for (const issue of issues) {
    const path = issue.path.map(String);
    const key = `${path.map((part) => (/^\d+$/u.test(part) ? "*" : part)).join(".") || "(全体)"}: ${issue.message}`;
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { first: `${path.join(".") || "(全体)"}: ${issue.message}`, count: 1 });
  }
  return [...groups.values()].map((group) =>
    group.count === 1 ? group.first : `${group.first} (同じ誤りがほかに ${group.count - 1} か所)`,
  );
}

/** 台本の本体 (JSON の値) を、検証と検査にかける。見直しの出力の `script` にも使う。 */
export function validateScriptValue(
  raw: unknown,
  topic: Topic,
  policy?: ScriptPolicy,
  outline?: Outline,
  captionChars?: number,
  titleLimits?: TitleLimits,
): Attempt {
  const visuals = normalizeVisuals(raw);
  const scenes = normalizeScenes(visuals.value, {
    ...(captionChars === undefined ? {} : { captionChars }),
  });
  const normalized = { value: scenes.value, warnings: [...visuals.warnings, ...scenes.warnings] };
  const parsed = Script.safeParse(normalized.value);
  if (!parsed.success) {
    return {
      ok: false,
      problems: groupSchemaIssues(parsed.error.issues),
    };
  }
  const check = checkScript(parsed.data, topic, policy, titleLimits ?? DEFAULT_TITLE_LIMITS);
  const problems = [
    ...summarizeProblems(check.problems),
    ...(outline ? checkStructure(parsed.data, outline) : []),
  ];
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, script: parsed.data, check, warnings: normalized.warnings };
}

/**
 * 台本を書く。クライアントごとに、検証か検査に落ちたら 1 回だけ作り直し、
 * それでも駄目か、通信の失敗なら、次のクライアントへ回す。
 */
export async function generateScript(options: GenerateScriptOptions): Promise<GeneratedScript> {
  const { clients, topic, dictionary } = options;
  const jsonSchema = withScenes(withVisualComponentEnum(toLlmJsonSchema(scriptJsonSchema())));
  const dictionarySurfaces = dictionary.entries.map((entry) => entry.surface);
  const shorts = options.shorts ?? { targetMs: 50_000, charsPerSecond: 5 };

  const stage = await runLlmStage<Extract<Attempt, { ok: true }>>({
    clients,
    what: "台本",
    logName: "script",
    log: options.log,
    request: (problems) => ({
      system: SYSTEM_PROMPT,
      prompt: buildPrompt({
        topic,
        dictionarySurfaces,
        shortsTargetChars: shortsTargetChars({
          shortsTargetMs: shorts.targetMs,
          charsPerSecond: shorts.charsPerSecond,
        }),
        shortsTargetSeconds: Math.round(shorts.targetMs / 1000),
        ...(options.sentenceChars === undefined ? {} : { sentenceChars: options.sentenceChars }),
        ...(options.captionChars === undefined ? {} : { captionChars: options.captionChars }),
        ...(options.thumbnailChars === undefined ? {} : { thumbnailChars: options.thumbnailChars }),
        ...(problems ? { problems } : {}),
        ...(options.facts ? { facts: options.facts } : {}),
        ...(options.outline ? { outline: options.outline } : {}),
      }),
      jsonSchema,
      schemaName: "script",
      jsonModeNotes: [VISUAL_COMPONENT_NOTE, SCENE_NOTE],
    }),
    validate: (text) => {
      const json = parseJsonText(text);
      if (!json.ok) return json;
      const result = validateScriptValue(
        json.value,
        topic,
        options.policy,
        options.outline,
        options.captionChars,
        options.titleLimits,
      );
      return result.ok ? { ok: true, value: result } : result;
    },
  });

  const log = options.log ?? (() => {});
  const { script, check, warnings } = stage.value;
  for (const warning of warnings) {
    log(`script: 警告: ${stage.client.id}:${stage.client.model}: ${warning}`);
  }
  const review = reviewPronunciations(script, dictionary);
  return {
    script: { ...script, pronunciations: review.proposals },
    check,
    report: toReport(review),
    client: stage.client.id,
    model: stage.client.model,
    clientIndex: stage.clientIndex,
    attempts: stage.attempts,
    ...(stage.retries.length > 0 ? { retries: stage.retries } : {}),
    promptVersion: PROMPT_VERSION,
    warnings,
  };
}
