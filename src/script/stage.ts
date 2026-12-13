import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { shortsTargetChars, type Config } from "../core/config.js";
import type { StageDefinition } from "../core/runner.js";
import { Topic } from "../core/types.js";
import {
  DEFAULT_MAX_CALLS_PER_MODEL,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MAX_TOTAL_MS,
  llmStageClientsFromEnv,
  clientsForStage,
  llmSince,
  LlmUsage,
  type FetchFn,
  type LlmClient,
  type LlmProviderChoice,
  type LlmSettings,
  type RunProcess,
} from "../llm/index.js";
import {
  DEFAULT_DICTIONARY_PATH,
  loadPronunciationDictionary,
} from "../speech/dictionary/index.js";
import {
  ArticleBodySkipped,
  DEFAULT_PAGE_POLICY_PATH,
  fetchArticleBody,
  loadFeedsConfig,
  loadPagePolicy,
  type FeedsConfig,
  type PagePolicy,
} from "../sources/index.js";
import { checkScript, DEFAULT_SCRIPT_POLICY_PATH, loadScriptPolicy } from "./check.js";
import { fixtureScript } from "./fixture.js";
import {
  ScriptGenerationError,
  type GeneratedScript,
  type GenerateScriptOptions,
} from "./generate.js";
import { generateStagedScript, type StagedScript } from "./pipeline.js";
import { materialChars, ThinMaterialError } from "./materials.js";
import { PROMPT_VERSION } from "./prompt.js";
import { reviewPronunciations, toReport } from "./pronunciation.js";

export const TOPIC_FILE = "topic.json";
/**
 * 記事の本文を、台本を作る間だけ置くファイル。段階の終わりに消すので、archive にも artifact にも残らない
 * (archive の許可の一覧にも入れない)。
 */
export const ARTICLE_BODY_FILE = "article-body.txt";
export const DEFAULT_FEEDS_PATH = "config/feeds.json";

export const SCRIPT_FILE = "script.json";
export const SCRIPT_CHECK_FILE = "script.check.json";
export const PRONUNCIATION_REPORT_FILE = "pronunciation-report.json";
/** 段階ごとの出力: (1) 事実の一覧 (2) 構成 (3) 下書き (4) 見直しの指摘と、使った台本 */
export const FACTS_FILE = "script.facts.json";
export const OUTLINE_FILE = "script.outline.json";
export const DRAFT_FILE = "script.draft.json";
export const REVIEW_FILE = "script.review.json";

export interface ScriptStageDeps {
  /** `GEMINI_API_KEY`・`ANTHROPIC_API_KEY` を読む。dry-run では読まない */
  env: Record<string, string | undefined>;
  dictionaryPath?: string;
  /** 台本の検査の設定のファイル。省くと `config/script-policy.json` */
  policyPath?: string;
  /** Gemini の呼び出しに使う `fetch`。テストで差し替える */
  fetch?: FetchFn;
  /** Claude の呼び出しに使う `fetch`。テストで差し替える */
  claudeFetch?: FetchFn;
  /** 設定の `llm` (モデルの順・thinking・effort・タイムアウト)。省くと既定 */
  llm?: Partial<LlmSettings>;
  /** 選定と共有する、LLM を呼んだ回数の記録。省くと台本だけで数える */
  usage?: LlmUsage;
  /** 記事のページを取るときの待ち。テストで時間を進めるときに差し替える */
  sleep?: (ms: number) => Promise<void>;
  /** 記事の本文を取る HTTP の呼び出し。省くと `fetch`。テストで差し替える */
  articleFetch?: typeof fetch;
  /** フィードの設定 (どの記事の全文を使うか)。省くと `config/feeds.json` */
  feeds?: FeedsConfig;
  feedsPath?: string;
  /** 記事のページを取るときの決まり。省くと `config/article-page.json` */
  pagePolicy?: PagePolicy;
  pagePolicyPath?: string;
  /** テストで LLM のクライアントを差し替える (指定すると env は見ない) */
  clients?: readonly LlmClient[];
  /** 使う提供元。`claude-code` なら、手元の `claude -p` だけを使う (手元の実行だけ) */
  provider?: LlmProviderChoice;
  /** `claude` の子プロセスの実行 (テストで差し替える) */
  claudeCodeRun?: RunProcess;
  /**
   * 手元のメモの本文を読む (手元の実行で `--inbox-body` を付けたときだけ)。本文は、`claude-code` の
   * クライアントにだけ渡し、ファイル・ログには出さない。dry-run では呼ばない。
   */
  memoBody?: (topic: Topic) => Promise<string | undefined>;
}

function clientsForRun(
  deps: ScriptStageDeps,
  usage: LlmUsage,
  log: (m: string) => void,
): Pick<GenerateScriptOptions, "clients" | "stageClients"> {
  if (deps.clients) return { clients: [...deps.clients] };
  const all = llmStageClientsFromEnv(deps.env, {
    log,
    ...(deps.llm ? { settings: deps.llm } : {}),
    ...(deps.provider ? { provider: deps.provider } : {}),
    ...(deps.claudeCodeRun ? { claudeCodeRun: deps.claudeCodeRun } : {}),
    usage,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    ...(deps.claudeFetch ? { claudeFetch: deps.claudeFetch } : {}),
  });
  const stages = {
    facts: clientsForStage(all, "facts"),
    outline: clientsForStage(all, "outline"),
    write: clientsForStage(all, "write"),
    review: clientsForStage(all, "review"),
  };
  if (Object.values(stages).every((list) => list.length === 0)) {
    throw new ScriptGenerationError("GEMINI_API_KEY か ANTHROPIC_API_KEY が要ります");
  }
  return { clients: all.default, stageClients: stages };
}

/** メモの本文を渡してよいのは、手元の `claude -p` のクライアントだけ */
function assertOnlyClaudeCode(clients: Pick<GenerateScriptOptions, "clients" | "stageClients">) {
  const all = [...(clients.clients ?? []), ...Object.values(clients.stageClients ?? {}).flat()];
  if (all.some((client) => client.id !== "claude-code")) {
    throw new ScriptGenerationError(
      "メモの本文は、claude-code 以外の LLM には渡せません (--llm claude-code を付けてください)",
    );
  }
}

type ArticleBodyOutcome =
  | { status: "skipped" }
  | { status: "failed" }
  | { status: "refused"; rule: string }
  | { status: "ok"; text: string; originalChars: number; truncated: boolean };

/**
 * 題材が GitHub Blog・Qiita の記事か、決まりを満たす記事のページなら、本文を取って実行のディレクトリに置く。
 * 取れなくても止めず、警告を出して要約で続ける。ログには長さと成否だけを出す (本文は出さない)。
 */
async function tryFetchArticleBody(
  topic: Topic,
  deps: ScriptStageDeps,
  ctx: { runDir: string; config: Config; log: (m: string) => void },
): Promise<ArticleBodyOutcome> {
  try {
    const body = await fetchArticleBody(
      topic.url,
      async () => deps.feeds ?? (await loadFeedsConfig(deps.feedsPath ?? DEFAULT_FEEDS_PATH)),
      {
        fetch: deps.articleFetch ?? fetch,
        maxChars: ctx.config.articleBody.maxChars,
        timeoutMs: ctx.config.articleBody.timeoutMs,
        pagePolicy: async () =>
          deps.pagePolicy ??
          (await loadPagePolicy(deps.pagePolicyPath ?? DEFAULT_PAGE_POLICY_PATH)),
        sleep: deps.sleep,
      },
    );
    if (body === undefined) return { status: "skipped" };
    await mkdir(ctx.runDir, { recursive: true });
    await writeFile(join(ctx.runDir, ARTICLE_BODY_FILE), body.text);
    const used = [...body.text].length;
    ctx.log(
      body.truncated
        ? `script: 記事の本文が長いので、先頭の ${used} 文字に切って使います (元は ${body.originalChars} 文字)`
        : `script: 記事の本文を取りました (${used} 文字)`,
    );
    return { status: "ok", ...body };
  } catch (error) {
    if (error instanceof ArticleBodySkipped) {
      // どの決まりで取らなかったかだけを出す (URL は出さない)
      ctx.log(`script: 記事のページは、決まり (${error.rule}) により取りません。要約で続けます`);
      return { status: "refused", rule: error.rule };
    }
    const reason = error instanceof Error ? error.message : String(error);
    ctx.log(`警告: 記事の本文を取れなかったので、要約で続けます: ${reason}`);
    return { status: "failed" };
  }
}

/** `script` の段階。dry-run では API を呼ばず、決まった台本 (fixture) を返す。 */
export function createScriptStage(deps: ScriptStageDeps): StageDefinition {
  const usage =
    deps.usage ??
    new LlmUsage(
      deps.llm?.maxCallsPerRun ?? DEFAULT_MAX_CALLS_PER_RUN,
      deps.llm?.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS,
      deps.llm?.maxCallsPerModel ?? DEFAULT_MAX_CALLS_PER_MODEL,
    );
  return {
    name: "script",
    inputs: [TOPIC_FILE],
    outputs: [
      SCRIPT_FILE,
      SCRIPT_CHECK_FILE,
      PRONUNCIATION_REPORT_FILE,
      FACTS_FILE,
      OUTLINE_FILE,
      DRAFT_FILE,
      REVIEW_FILE,
    ],
    hashExtra: (ctx) =>
      `${PROMPT_VERSION}:${ctx.dryRun}:${ctx.config.timeline.shortsTargetMs}:${ctx.config.timeline.charsPerSecond}${deps.memoBody ? ":memo" : ""}`,
    run: async (ctx) => {
      const usageBefore = usage.snapshot();
      const stored = Topic.parse(JSON.parse(await readFile(join(ctx.runDir, TOPIC_FILE), "utf8")));
      const dictionary = await loadPronunciationDictionary(
        deps.dictionaryPath ?? DEFAULT_DICTIONARY_PATH,
      );

      const policy = await loadScriptPolicy(deps.policyPath ?? DEFAULT_SCRIPT_POLICY_PATH);

      // 記事の本文は、dry-run では取らない。台本を作る間だけ手元に置き、終わったら消す
      let topic = stored;
      let articleBody:
        | {
            fetched: boolean;
            skippedBy?: string;
            chars?: number;
            truncated?: boolean;
            originalChars?: number;
          }
        | undefined;
      if (!ctx.dryRun) {
        const body = await tryFetchArticleBody(stored, deps, ctx);
        if (body.status !== "skipped") {
          articleBody =
            body.status === "ok"
              ? {
                  fetched: true,
                  chars: [...body.text].length,
                  ...(body.truncated ? { truncated: true, originalChars: body.originalChars } : {}),
                }
              : body.status === "refused"
                ? { fetched: false, skippedBy: body.rule }
                : { fetched: false };
          if (body.status === "ok") {
            topic = { ...stored, materials: { ...stored.materials, articleBody: body.text } };
          }
        }
      }

      // 手元のメモの本文は、台本を作る間だけ手元 (メモリ) に置く。ファイルにもログにも出さない (長さも出さない)
      let memoUsed = false;
      if (!ctx.dryRun && deps.memoBody) {
        const memo = await deps.memoBody(stored);
        if (memo) {
          topic = { ...topic, materials: { ...topic.materials, memoBody: memo } };
          memoUsed = true;
          ctx.log("script: 手元のメモの本文を材料に加えます");
        } else {
          ctx.log("script: 手元のメモの本文を読めなかったので、加えません");
        }
      }

      if (!ctx.dryRun) {
        const chars = materialChars(topic);
        if (chars < ctx.config.script.minMaterialChars) {
          await rm(join(ctx.runDir, ARTICLE_BODY_FILE), { force: true });
          throw new ThinMaterialError(chars, ctx.config.script.minMaterialChars);
        }
      }

      let result: GeneratedScript;
      let staged: StagedScript | undefined;
      try {
        if (ctx.dryRun) {
          const fixture = fixtureScript(topic.key);
          const review = reviewPronunciations(fixture, dictionary);
          result = {
            script: { ...fixture, pronunciations: review.proposals },
            check: checkScript(fixture, topic, policy),
            report: toReport(review),
            client: "fixture",
            model: "fixture",
            clientIndex: 0,
            attempts: 0,
            promptVersion: PROMPT_VERSION,
            warnings: [],
          };
        } else {
          const clients = clientsForRun(deps, usage, ctx.log);
          if (memoUsed) assertOnlyClaudeCode(clients);
          staged = await generateStagedScript({
            ...clients,
            topic,
            dictionary,
            policy,
            shorts: {
              targetMs: ctx.config.timeline.shortsTargetMs,
              charsPerSecond: ctx.config.timeline.charsPerSecond,
            },
            sentenceChars: ctx.config.script.sentenceChars,
            captionChars: ctx.config.script.captionChars,
            thumbnailChars: ctx.config.script.thumbnailChars,
            titleLimits: {
              thumbnailMaxChars: ctx.config.script.thumbnailMaxChars,
              shortsMaxChars: shortsTargetChars({
                shortsTargetMs: ctx.config.timeline.shortsMaxMs,
                charsPerSecond: ctx.config.timeline.charsPerSecond,
              }),
            },
            log: ctx.log,
          });
          result = staged;
        }
      } finally {
        await rm(join(ctx.runDir, ARTICLE_BODY_FILE), { force: true });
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
        ...(result.retries && result.retries.length > 0
          ? {
              retryCount: result.retries.length,
              // 作り直させた段・モデル・検査の誤り (本文は伏せてある)
              retries: result.retries,
            }
          : {}),
        ...(staged
          ? {
              stageAttempts: staged.stageAttempts,
              reviewApplied: staged.review.applied,
              findings: staged.review.findings.length,
              ungroundedNumbers: staged.ungroundedNumbers,
            }
          : {}),
        ...(articleBody ? { articleBody } : {}),
        ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
      });
      await write(PRONUNCIATION_REPORT_FILE, result.report);
      if (staged) {
        // メモを元にした事実 (その本文の言い換え) は、記録に残さない
        await write(FACTS_FILE, {
          ...staged.facts,
          facts: staged.facts.facts.filter((fact) => fact.source !== "memo"),
        });
        await write(OUTLINE_FILE, staged.outline);
        await write(DRAFT_FILE, staged.draft);
        await write(REVIEW_FILE, { ...staged.review, script: staged.script });
      } else {
        // dry-run: 段階は動かさない。ファイルがそろうように、印だけ書く
        for (const name of [FACTS_FILE, OUTLINE_FILE, DRAFT_FILE, REVIEW_FILE]) {
          await write(name, { skipped: "dry-run" });
        }
      }
      if (result.retries && result.retries.length > 0) {
        const detail = result.retries.map((r) => `${r.stage} (${r.model})`).join("、");
        ctx.log(
          `script: 検査の誤りを添えて ${result.retries.length} 回作り直させました: ${detail}`,
        );
      }
      const llm = llmSince(usage, usageBefore);
      const form = llm?.schemaForm === "json" ? "JSON モード" : "簡単なスキーマ";
      ctx.log(
        `script: ${result.client} (${result.model}) で作りました${llm?.schemaForm ? ` (${form})` : ""}。未登録の語 ${result.report.unregistered.length} 件`,
      );
      return llm ? { llm } : {};
    },
  };
}
