import { Script, scriptJsonSchema } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import { LlmError, toLlmJsonSchema, type LlmClient } from "../llm/index.js";
import type { PronunciationDictionary, PronunciationReport } from "../speech/dictionary/index.js";
import { checkScript, type ScriptCheck, type ScriptPolicy } from "./check.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";
import { PROMPT_VERSION, SYSTEM_PROMPT, buildPrompt } from "./prompt.js";

export class ScriptGenerationError extends Error {
  override name = "ScriptGenerationError";
}

export interface GenerateScriptOptions {
  /** 使う順 (設定のモデルの順に Gemini、最後に Groq)。前のものが失敗したら次へ回す */
  clients: readonly LlmClient[];
  topic: Topic;
  dictionary: PronunciationDictionary;
  /** 台本の検査の設定 (侮辱の語)。省くと語の検査はしない */
  policy?: ScriptPolicy;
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
}

type Attempt = { ok: true; script: Script; check: ScriptCheck } | { ok: false; problems: string[] };

function validate(text: string, topic: Topic, policy?: ScriptPolicy): Attempt {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["出力が JSON ではありません"] };
  }
  const parsed = Script.safeParse(raw);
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
  return { ok: true, script: parsed.data, check };
}

/**
 * 台本を作る。クライアントごとに、検証か検査に落ちたら 1 回だけ作り直し、
 * それでも駄目か、通信の失敗なら、次のクライアントへ回す。
 */
export async function generateScript(options: GenerateScriptOptions): Promise<GeneratedScript> {
  const { clients, topic, dictionary } = options;
  const log = options.log ?? (() => {});
  const jsonSchema = toLlmJsonSchema(scriptJsonSchema());
  const dictionarySurfaces = dictionary.entries.map((entry) => entry.surface);
  const failures: string[] = [];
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
            ...(problems ? { problems } : {}),
          }),
          jsonSchema,
          schemaName: "script",
        });
      } catch (error) {
        if (!(error instanceof LlmError)) throw error;
        log(`script: ${label} の呼び出しに失敗しました: ${error.message}`);
        failures.push(`${label}: ${error.message}`);
        break;
      }
      const result = validate(text, topic, options.policy);
      if (result.ok) {
        const review = reviewPronunciations(result.script, dictionary);
        return {
          script: { ...result.script, pronunciations: review.proposals },
          check: result.check,
          report: toReport(review),
          client: client.id,
          model: client.model,
          attempts,
          promptVersion: PROMPT_VERSION,
        };
      }
      problems = result.problems;
      log(`script: ${label} の出力が通りませんでした (${round + 1} 回目): ${problems[0]}`);
      if (round === 1) failures.push(`${label}: ${problems.slice(0, 3).join(" / ")}`);
    }
  }
  const note = clients.some((client) => client.id === "groq")
    ? []
    : ["(GROQ_API_KEY がないので、Groq の予備は使っていません)"];
  throw new ScriptGenerationError(`台本を作れませんでした\n${[...failures, ...note].join("\n")}`);
}
