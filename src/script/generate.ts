import { shortsTargetChars } from "../core/config.js";
import { Script, scriptJsonSchema } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import {
  LlmError,
  QUOTA_EXHAUSTED_ERROR_KIND,
  QUOTA_EXHAUSTED_MESSAGE,
  toLlmJsonSchema,
  type LlmClient,
} from "../llm/index.js";
import type { PronunciationDictionary, PronunciationReport } from "../speech/dictionary/index.js";
import { checkScript, type ScriptCheck, type ScriptPolicy } from "./check.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";
import { PROMPT_VERSION, SYSTEM_PROMPT, buildPrompt } from "./prompt.js";
import { normalizeVisuals, VISUAL_COMPONENT_NOTE, withVisualComponentEnum } from "./visual.js";

export class ScriptGenerationError extends Error {
  override name = "ScriptGenerationError";
}

/** すべてのモデルが 1 日の無料枠を使い切ったとき。通知には `errorKind` を渡す */
export class QuotaExhaustedError extends ScriptGenerationError {
  override name = "QuotaExhaustedError";
  readonly errorKind = QUOTA_EXHAUSTED_ERROR_KIND;
}

export interface GenerateScriptOptions {
  /** 使う順 (設定のモデルの順)。一時的な失敗のやり直しは、クライアントの側で済んでいる。前のものが失敗したら次へ回す */
  clients: readonly LlmClient[];
  topic: Topic;
  dictionary: PronunciationDictionary;
  /** 台本の検査の設定 (侮辱の語)。省くと語の検査はしない */
  policy?: ScriptPolicy;
  /** Shorts の目標の長さ (ミリ秒) と話す速さ (文字/秒)。省くと設定の既定 (30 秒・5 文字/秒) */
  shorts?: { targetMs: number; charsPerSecond: number };
  log?: (message: string) => void;
}

export interface GeneratedScript {
  script: Script;
  check: ScriptCheck;
  report: PronunciationReport;
  /** 台本を出したクライアントとモデル */
  client: string;
  model: string;
  /** 全部で LLM を呼んだ回数 */
  attempts: number;
  promptVersion: string;
  /** 検証の前に直したこと (知らない画面の部品を `bullets` にした、など) */
  warnings: string[];
}

type Attempt =
  | { ok: true; script: Script; check: ScriptCheck; warnings: string[] }
  | { ok: false; problems: string[] };

function validate(text: string, topic: Topic, policy?: ScriptPolicy): Attempt {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["出力が JSON ではありません"] };
  }
  const normalized = normalizeVisuals(raw);
  const parsed = Script.safeParse(normalized.value);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(全体)"}: ${issue.message}`,
      ),
    };
  }
  const check = checkScript(parsed.data, topic, policy);
  if (!check.ok) return { ok: false, problems: check.problems.map((problem) => problem.message) };
  return { ok: true, script: parsed.data, check, warnings: normalized.warnings };
}

/**
 * 台本を作る。クライアントごとに、検証か検査に落ちたら 1 回だけ作り直し、
 * それでも駄目か、通信の失敗なら、次のクライアントへ回す。
 */
export async function generateScript(options: GenerateScriptOptions): Promise<GeneratedScript> {
  const { clients, topic, dictionary } = options;
  const log = options.log ?? (() => {});
  const jsonSchema = withVisualComponentEnum(toLlmJsonSchema(scriptJsonSchema()));
  const dictionarySurfaces = dictionary.entries.map((entry) => entry.surface);
  const shorts = options.shorts ?? { targetMs: 30_000, charsPerSecond: 5 };
  const failures: string[] = [];
  /** 1 日の無料枠を使い切って、使えなかったモデル */
  const exhausted = new Set<string>();
  let attempts = 0;

  for (const client of clients) {
    const label = `${client.id}:${client.model}`;
    let problems: string[] | undefined;
    for (let round = 0; round < 2; round++) {
      attempts++;
      let text: string;
      try {
        text = await client.generateJson({
          system: SYSTEM_PROMPT,
          prompt: buildPrompt({
            topic,
            dictionarySurfaces,
            shortsTargetChars: shortsTargetChars({
              shortsTargetMs: shorts.targetMs,
              charsPerSecond: shorts.charsPerSecond,
            }),
            shortsTargetSeconds: Math.round(shorts.targetMs / 1000),
            ...(problems ? { problems } : {}),
          }),
          jsonSchema,
          schemaName: "script",
          jsonModeNotes: [VISUAL_COMPONENT_NOTE],
        });
      } catch (error) {
        if (!(error instanceof LlmError)) throw error;
        if (error.quota === "exhausted") exhausted.add(label);
        log(`script: ${label} の呼び出しに失敗しました: ${error.message}`);
        failures.push(`${label}: ${error.message}`);
        break;
      }
      const result = validate(text, topic, options.policy);
      if (result.ok) {
        for (const warning of result.warnings) log(`script: 警告: ${label}: ${warning}`);
        const review = reviewPronunciations(result.script, dictionary);
        return {
          script: { ...result.script, pronunciations: review.proposals },
          check: result.check,
          report: toReport(review),
          client: client.id,
          model: client.model,
          attempts,
          promptVersion: PROMPT_VERSION,
          warnings: result.warnings,
        };
      }
      problems = result.problems;
      log(`script: ${label} の出力が通りませんでした (${round + 1} 回目): ${problems[0]}`);
      if (round === 1) failures.push(`${label}: ${problems.slice(0, 3).join(" / ")}`);
    }
  }
  const models = new Set(clients.map((c) => `${c.id}:${c.model}`));
  if (models.size > 0 && exhausted.size === models.size) {
    throw new QuotaExhaustedError(
      `${QUOTA_EXHAUSTED_MESSAGE} (使い切り: ${[...exhausted].join("、")})\n${failures.join("\n")}`,
    );
  }
  throw new ScriptGenerationError(
    `台本を作れませんでした (${new Set(clients.map((c) => `${c.id}:${c.model}`)).size} 個のモデルがすべて失敗しました)\n${failures.join("\n")}`,
  );
}
