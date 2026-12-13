import { shortsTargetChars } from "../core/config.js";
import type { Script } from "../core/script-schema.js";
import { toLlmJsonSchema, type LlmClient } from "../llm/index.js";
import { scriptLines } from "./check.js";
import {
  generateScript,
  validateScriptValue,
  type GeneratedScript,
  type GenerateScriptOptions,
} from "./generate.js";
import {
  ScriptGenerationError,
  parseJsonText,
  runLlmStage,
  type RetryRecord,
  type Validation,
} from "./llm-stage.js";
import { presentMaterialIds, ungroundedNumbers } from "./materials.js";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildFactsPrompt,
  buildOutlinePrompt,
  buildReviewPrompt,
} from "./prompt.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";
import {
  FactList,
  Finding,
  Outline,
  checkFacts,
  checkOutline,
  factListJsonSchema,
  outlineJsonSchema,
  reviewJsonSchema,
} from "./steps.js";
import { SCENE_NOTE, withScenes } from "./scene.js";
import { VISUAL_COMPONENT_NOTE, withVisualComponentEnum } from "./visual.js";
import { z } from "zod";

/** 段階ごとに LLM を呼んだ回数 (やり直しを含む) */
export interface StageAttempts {
  facts: number;
  outline: number;
  write: number;
  review: number;
}

export interface ReviewResult {
  /** 見直しの指摘 */
  findings: Finding[];
  /** 見直しで直した台本を使ったか。見直しが通らなかったときは、下書きを使う */
  applied: boolean;
  /** 見直しの結果を使わなかった理由 */
  skippedReason?: string;
}

export interface StagedScript extends GeneratedScript {
  facts: FactList;
  outline: Outline;
  /** 見直しの前の台本 (検査を通ったもの) */
  draft: Script;
  review: ReviewResult;
  /** 最終の台本に残った、材料に見当たらない数字の疑い (目安) */
  ungroundedNumbers: string[];
  stageAttempts: StageAttempts;
}

const ReviewOutput = z.object({ findings: z.array(Finding).max(30), script: z.unknown() });

/**
 * 台本を段階に分けて作る: (1) 材料から事実を抜き出す (2) 構成を作る (3) 書く (4) 見直す。
 * 各段階の出力を返す。見直しが通らなかったら、検査を通った下書きを使う。
 * LLM の回数は、順調なら 4 回。次のモデルへの切り替えは、共有の回数の上限の中で行う。段ごとのモデルの順は `stageClients` で決め、前の段階で失敗したモデルは、その段の順の最後に回す。
 */
export async function generateStagedScript(options: GenerateScriptOptions): Promise<StagedScript> {
  const { topic, dictionary } = options;
  const log = options.log ?? (() => {});
  const shorts = options.shorts ?? { targetMs: 50_000, charsPerSecond: 5 };
  const dictionarySurfaces = dictionary.entries.map((entry) => entry.surface);
  const label = (client: LlmClient) => `${client.id}:${client.model}`;
  /** これまでの段階で失敗したモデル。後の段階では、順の最後に回す (呼び直しは、ほかが全部だめなときだけ) */
  const failed = new Set<string>();
  const order = (stage: "facts" | "outline" | "write" | "review"): LlmClient[] => {
    const list = options.stageClients?.[stage] ?? options.clients;
    return [
      ...list.filter((client) => !failed.has(label(client))),
      ...list.filter((client) => failed.has(label(client))),
    ];
  };
  /** 成功したクライアントより前に試して失敗したものを、失敗として覚える */
  const markFailed = (tried: readonly LlmClient[], clientIndex: number): void => {
    for (const client of tried.slice(0, clientIndex)) failed.add(label(client));
  };

  // (1) 事実
  const present = presentMaterialIds(topic);
  const factsOrder = order("facts");
  const factsStage = await runLlmStage<FactList>({
    clients: factsOrder,
    what: "事実の一覧",
    logName: "script:facts",
    log,
    request: (problems) => ({
      system: SYSTEM_PROMPT,
      prompt: buildFactsPrompt({ topic, ...(problems ? { problems } : {}) }),
      jsonSchema: toLlmJsonSchema(factListJsonSchema()),
      schemaName: "facts",
    }),
    validate: (text) => {
      const json = parseJsonText(text);
      if (!json.ok) return json;
      const parsed = FactList.safeParse(json.value);
      if (!parsed.success) return { ok: false, problems: zodProblems(parsed.error) };
      const problems = checkFacts(parsed.data, present);
      return problems.length > 0 ? { ok: false, problems } : { ok: true, value: parsed.data };
    },
  });
  markFailed(factsOrder, factsStage.clientIndex);
  const facts = factsStage.value;

  // (2) 構成。決まった節の型がそろわなければ作り直す
  const outlineOrder = order("outline");
  const outlineStage = await runLlmStage<Outline>({
    clients: outlineOrder,
    what: "構成",
    logName: "script:outline",
    log,
    request: (problems) => ({
      system: SYSTEM_PROMPT,
      prompt: buildOutlinePrompt({ topic, facts, ...(problems ? { problems } : {}) }),
      jsonSchema: toLlmJsonSchema(outlineJsonSchema()),
      schemaName: "outline",
    }),
    validate: (text) => {
      const json = parseJsonText(text);
      if (!json.ok) return json;
      const parsed = Outline.safeParse(json.value);
      if (!parsed.success) return { ok: false, problems: zodProblems(parsed.error) };
      const problems = checkOutline(parsed.data, facts);
      return problems.length > 0 ? { ok: false, problems } : { ok: true, value: parsed.data };
    },
  });
  markFailed(outlineOrder, outlineStage.clientIndex);
  const outline = outlineStage.value;

  // (3) 書く
  const writeOrder = order("write");
  const draft = await generateScript({ ...options, clients: writeOrder, facts, outline });
  markFailed(writeOrder, draft.clientIndex);

  // (4) 見直す。通らなければ、下書きを使う
  const review = await reviewDraft();

  async function reviewDraft(): Promise<{
    result: ReviewResult;
    attempts: number;
    retries: RetryRecord[];
    final: Pick<GeneratedScript, "script" | "check" | "client" | "model" | "warnings">;
  }> {
    const fallback = (reason: string, attempts: number, retries: RetryRecord[]) => ({
      result: { findings: [], applied: false, skippedReason: reason } satisfies ReviewResult,
      attempts,
      retries,
      final: {
        script: draft.script,
        check: draft.check,
        client: draft.client,
        model: draft.model,
        warnings: [...draft.warnings, `見直しを使わず、下書きを使いました: ${reason}`],
      },
    });
    const suspect = ungroundedNumbers(topic, scriptLines(draft.script));
    const jsonSchema = withReviewVisualEnum(toLlmJsonSchema(reviewJsonSchema()));
    let validated:
      | {
          findings: Finding[];
          value: Extract<ReturnType<typeof validateScriptValue>, { ok: true }>;
        }
      | undefined;
    try {
      const stage = await runLlmStage<NonNullable<typeof validated>>({
        clients: order("review"),
        what: "見直し",
        logName: "script:review",
        log,
        request: (problems) => ({
          system: SYSTEM_PROMPT,
          prompt: buildReviewPrompt({
            topic,
            facts,
            outline,
            draft: JSON.stringify(draft.script),
            suspectNumbers: suspect,
            dictionarySurfaces,
            shortsTargetChars: shortsTargetChars({
              shortsTargetMs: shorts.targetMs,
              charsPerSecond: shorts.charsPerSecond,
            }),
            shortsTargetSeconds: Math.round(shorts.targetMs / 1000),
            ...(options.sentenceChars === undefined
              ? {}
              : { sentenceChars: options.sentenceChars }),
            ...(options.captionChars === undefined ? {} : { captionChars: options.captionChars }),
            ...(options.thumbnailChars === undefined
              ? {}
              : { thumbnailChars: options.thumbnailChars }),
            ...(problems ? { problems } : {}),
          }),
          jsonSchema,
          schemaName: "review",
          jsonModeNotes: [VISUAL_COMPONENT_NOTE, SCENE_NOTE],
        }),
        validate: (text): Validation<NonNullable<typeof validated>> => {
          const json = parseJsonText(text);
          if (!json.ok) return json;
          const parsed = ReviewOutput.safeParse(json.value);
          if (!parsed.success) return { ok: false, problems: zodProblems(parsed.error) };
          const result = validateScriptValue(
            parsed.data.script,
            topic,
            options.policy,
            outline,
            options.captionChars,
            options.titleLimits,
          );
          if (!result.ok) return result;
          return { ok: true, value: { findings: parsed.data.findings, value: result } };
        },
      });
      validated = stage.value;
      for (const warning of validated.value.warnings) {
        log(`script: 警告: ${stage.client.id}:${stage.client.model}: ${warning}`);
      }
      return {
        result: { findings: validated.findings, applied: true },
        attempts: stage.attempts,
        retries: stage.retries,
        final: {
          script: validated.value.script,
          check: validated.value.check,
          client: stage.client.id,
          model: stage.client.model,
          warnings: validated.value.warnings,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`script: 見直しを使えませんでした。下書きを使います: ${message.split("\n")[0]}`);
      return fallback(
        message.split("\n")[0] ?? message,
        error instanceof ScriptGenerationError ? error.attempts : 0,
        error instanceof ScriptGenerationError ? error.retries : [],
      );
    }
  }

  const finalScript = review.final.script;
  const pron = reviewPronunciations(finalScript, dictionary);
  const stageAttempts: StageAttempts = {
    facts: factsStage.attempts,
    outline: outlineStage.attempts,
    write: draft.attempts,
    review: review.attempts,
  };
  const retries = [
    ...factsStage.retries,
    ...outlineStage.retries,
    ...(draft.retries ?? []),
    ...review.retries,
  ];
  return {
    script: { ...finalScript, pronunciations: pron.proposals },
    check: review.final.check,
    report: toReport(pron),
    client: review.final.client,
    model: review.final.model,
    clientIndex: draft.clientIndex,
    attempts:
      stageAttempts.facts + stageAttempts.outline + stageAttempts.write + stageAttempts.review,
    promptVersion: PROMPT_VERSION,
    warnings: review.final.warnings,
    facts,
    outline,
    draft: draft.script,
    review: review.result,
    ungroundedNumbers: ungroundedNumbers(topic, scriptLines(finalScript)),
    stageAttempts,
    ...(retries.length > 0 ? { retries } : {}),
  };
}

function zodProblems(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "(全体)"}: ${issue.message}`);
}

/** 見直しの出力の `script` にも、画面の部品の名前の `enum` を入れる */
function withReviewVisualEnum(schema: Record<string, unknown>): Record<string, unknown> {
  const script = (schema["properties"] as Record<string, unknown>)["script"] as Record<
    string,
    unknown
  >;
  withVisualComponentEnum(script);
  withScenes(script);
  return schema;
}
