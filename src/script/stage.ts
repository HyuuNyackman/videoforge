import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StageDefinition } from "../core/runner.js";
import { Topic } from "../core/types.js";
import {
  createGeminiClient,
  createGroqClient,
  type FetchFn,
  type LlmClient,
} from "../llm/index.js";
import {
  DEFAULT_DICTIONARY_PATH,
  loadPronunciationDictionary,
} from "../speech/dictionary/index.js";
import { checkScript } from "./check.js";
import { fixtureScript } from "./fixture.js";
import { generateScript, ScriptGenerationError, type GeneratedScript } from "./generate.js";
import { PROMPT_VERSION } from "./prompt.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";

export const TOPIC_FILE = "topic.json";
export const SCRIPT_FILE = "script.json";
export const SCRIPT_CHECK_FILE = "script.check.json";
export const PRONUNCIATION_REPORT_FILE = "pronunciation-report.json";

export interface ScriptStageDeps {
  /** `GEMINI_API_KEY`・`GROQ_API_KEY` を読む。dry-run では読まない */
  env: Record<string, string | undefined>;
  dictionaryPath?: string;
  fetch?: FetchFn;
  /** テストで LLM のクライアントを差し替える (指定すると env は見ない) */
  clients?: readonly LlmClient[];
}

function clientsFromEnv(deps: ScriptStageDeps, log: (m: string) => void): LlmClient[] {
  if (deps.clients) return [...deps.clients];
  const fetchOption = deps.fetch ? { fetch: deps.fetch } : {};
  const clients: LlmClient[] = [];
  const gemini = deps.env.GEMINI_API_KEY;
  const groq = deps.env.GROQ_API_KEY;
  if (gemini) clients.push(createGeminiClient({ apiKey: gemini, ...fetchOption }));
  else log("script: GEMINI_API_KEY がないので Gemini は使いません");
  if (groq) clients.push(createGroqClient({ apiKey: groq, ...fetchOption }));
  else log("script: GROQ_API_KEY がないので Groq は使いません");
  if (clients.length === 0) {
    throw new ScriptGenerationError("GEMINI_API_KEY か GROQ_API_KEY が要ります");
  }
  return clients;
}

/** `script` の段階。dry-run では API を呼ばず、決まった台本 (fixture) を返す。 */
export function createScriptStage(deps: ScriptStageDeps): StageDefinition {
  return {
    name: "script",
    inputs: [TOPIC_FILE],
    outputs: [SCRIPT_FILE, SCRIPT_CHECK_FILE, PRONUNCIATION_REPORT_FILE],
    hashExtra: (ctx) => `${PROMPT_VERSION}:${ctx.dryRun}`,
    run: async (ctx) => {
      const topic = Topic.parse(JSON.parse(await readFile(join(ctx.runDir, TOPIC_FILE), "utf8")));
      const dictionary = await loadPronunciationDictionary(
        deps.dictionaryPath ?? DEFAULT_DICTIONARY_PATH,
      );

      let result: GeneratedScript;
      if (ctx.dryRun) {
        const fixture = fixtureScript(topic.key);
        const review = reviewPronunciations(fixture, dictionary);
        result = {
          script: { ...fixture, pronunciations: review.proposals },
          check: checkScript(fixture, topic),
          report: toReport(review),
          client: "fixture",
          model: "fixture",
          attempts: 0,
          promptVersion: PROMPT_VERSION,
        };
      } else {
        result = await generateScript({
          clients: clientsFromEnv(deps, ctx.log),
          topic,
          dictionary,
          log: ctx.log,
        });
      }

      await mkdir(ctx.runDir, { recursive: true });
      const write = (name: string, value: unknown) =>
        writeFile(join(ctx.runDir, name), `${JSON.stringify(value, null, 2)}\n`);
      await write(SCRIPT_FILE, result.script);
      await write(SCRIPT_CHECK_FILE, {
        ...result.check,
        client: result.client,
        model: result.model,
        attempts: result.attempts,
        promptVersion: result.promptVersion,
      });
      await write(PRONUNCIATION_REPORT_FILE, result.report);
      ctx.log(
        `script: ${result.client} (${result.model}) で作りました。未登録の語 ${result.report.unregistered.length} 件`,
      );
    },
  };
}
