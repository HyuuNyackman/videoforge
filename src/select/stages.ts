import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  Candidate,
  Topic,
  type StageContext,
  type StageDefinition,
  type StageOutcome,
} from "../core/index.js";
import { llmSince, type LlmUsage } from "../llm/index.js";
import { collectCandidates, type Source, type SourceContext } from "../sources/index.js";
import { recordSelected, toDateString, type StateData } from "../state/index.js";
import type { ExcludeConfig } from "./exclude.js";
import type { TopicChooser } from "./model.js";
import { canonicalKey } from "./keys.js";
import { selectTopic, type SelectResult } from "./select.js";
import type { VetConfig } from "./vet.js";
import type { RepoFacts } from "../sources/index.js";
import type { InboxCandidates } from "../inbox/index.js";

export const CANDIDATES_FILE = "candidates.json";
export const TOPIC_FILE = "topic.json";

/** 段階が外に出るときに使うものをまとめた入れ物。 */
export interface SelectDeps {
  /** 設定で有効なソース。実行のたびに作る (dry-run では state に書かないものを返す) */
  sources: (ctx: StageContext) => Source[] | Promise<Source[]>;
  fetch?: typeof fetch;
  /** 履歴を読む。なければ空の履歴 */
  readHistory?: () => Promise<StateData["history"]>;
  /** `selected` を書く。dry-run では呼ばない */
  update?: (mutate: (data: StateData) => void) => Promise<void>;
  loadExclude: () => Promise<ExcludeConfig>;
  /** 足切りの設定。なければ足切りをしない */
  loadVet?: () => Promise<VetConfig>;
  /** 足切りのために、リポジトリの作者と README を取る */
  factsLoader?: (ctx: SourceContext) => (key: string) => Promise<RepoFacts>;
  /** 選定の LLM。なければ点数の 1 位 */
  chooser?: TopicChooser | undefined;
  /** 選定で使った LLM の回数を `manifest.json` に残すための記録 */
  usage?: LlmUsage | undefined;
  now?: () => Date;
  /**
   * 題材が決まってから実行の ID を決めるとき (`ctx.runId` は日付だけの仮の ID)。
   * 指定すると、`selected` はこの関数の ID で記録し、同じ日の `selected` は除外に使わない。
   */
  runIdFor?: (topicKey: string) => string;
  /**
   * 手元のメモから作った候補。選ぶときだけ読み、`candidates.json` には書かない
   * (メモの URL を、実行の成果物に残さないため)。鍵がないときなどは undefined を返す。
   */
  inbox?: (ctx: StageContext) => Promise<InboxCandidates | undefined>;
  /**
   * メモで題材を指定したとき (手元の実行だけ)。選ぶ段は飛ばし、`inbox` の候補の先頭を使う。
   * この指定では、メモの候補を読めないときに、ニュースへは戻らず失敗する。
   */
  inboxFixed?: boolean;
}

/** メモで指定したときの題材。候補の先頭 (メモの URL の順で、公開の情報を取れた最初のもの)。 */
function fixedPick(inbox: InboxCandidates | undefined): SelectResult {
  const first = inbox?.candidates[0];
  if (!first) {
    throw new Error("指定のメモの URL から、公開の情報を取れませんでした");
  }
  return { candidate: first, key: canonicalKey(first.key), reason: "メモで指定", method: "fixed" };
}

function sourceContext(deps: SelectDeps, ctx: StageContext): SourceContext {
  return {
    fetch: deps.fetch ?? globalThis.fetch,
    warn: (message) => ctx.log(`警告: ${message}`),
  };
}

/** collect: 有効なソースの候補をまとめ、`candidates.json` に書く。 */
export function createCollectStage(deps: SelectDeps): StageDefinition {
  return {
    name: "collect",
    inputs: [],
    outputs: [CANDIDATES_FILE],
    hashExtra: (ctx) => ctx.config.sources.join(","),
    run: async (ctx) => {
      const sources = await deps.sources(ctx);
      const { candidates, failures } = await collectCandidates(sources, sourceContext(deps, ctx));
      if (candidates.length === 0) {
        const detail = failures.map((f) => `${f.sourceId}: ${f.message}`).join(" / ");
        throw new Error(`候補をひとつも集められませんでした${detail ? ` (${detail})` : ""}`);
      }
      ctx.log(
        `collect: ${candidates.length} 件を集めました (失敗したソース: ${failures.length} 件)`,
      );
      await mkdir(ctx.runDir, { recursive: true });
      await writeFile(
        join(ctx.runDir, CANDIDATES_FILE),
        `${JSON.stringify(candidates, null, 2)}\n`,
      );
    },
  };
}

/** select: 候補から 1 つ選び、`topic.json` に書き、dry-run でなければ `selected` を記録する。 */
export function createSelectStage(deps: SelectDeps): StageDefinition {
  return {
    name: "select",
    inputs: [CANDIDATES_FILE],
    outputs: [TOPIC_FILE],
    hashExtra: (ctx) =>
      `${ctx.config.dedupe.publishedDays}:${ctx.config.dedupe.selectedDays}:${deps.chooser?.id ?? ""}`,
    run: async (ctx) => {
      const usageBefore = deps.usage?.snapshot();
      const outcome = (): StageOutcome => {
        const llm = llmSince(deps.usage, usageBefore);
        return llm ? { llm } : {};
      };
      const now = (deps.now ?? (() => new Date()))();
      const candidates = z
        .array(Candidate)
        .parse(JSON.parse(await readFile(join(ctx.runDir, CANDIDATES_FILE), "utf8")));
      const history = (await deps.readHistory?.()) ?? [];
      let inbox: InboxCandidates | undefined;
      try {
        inbox = await deps.inbox?.(ctx);
      } catch (error) {
        if (deps.inboxFixed) throw error;
        // 理由には、メモの題・URL が入らない。メモの候補なしで続ける
        ctx.log(
          `警告: メモの候補を読めなかったので、ニュースだけで続けます: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (inbox) ctx.log(`select: メモの候補 ${inbox.candidates.length} 件を加えます`);
      const picked: SelectResult = deps.inboxFixed
        ? fixedPick(inbox)
        : await selectTopic({
            reserved: new Set(inbox?.candidates.map((c) => c.key) ?? []),
            candidates: [...candidates, ...(inbox?.candidates ?? [])],
            history,
            exclude: await deps.loadExclude(),
            dedupe: ctx.config.dedupe,
            today: toDateString(now),
            now,
            chooser: deps.chooser,
            vet: deps.loadVet
              ? {
                  config: await deps.loadVet(),
                  loadFacts: deps.factsLoader?.(sourceContext(deps, ctx)),
                }
              : undefined,
            runId: ctx.runId,
            ...(deps.runIdFor ? { retryDate: ctx.runId } : {}),
            log: ctx.log,
          });

      const sourceCtx = sourceContext(deps, ctx);
      const source = (await deps.sources(ctx)).find((s) => s.id === picked.candidate.sourceId);
      let detail: { excerpt: string; license?: string | undefined } = {
        excerpt: picked.candidate.description ?? picked.candidate.title,
      };
      if (source) {
        try {
          detail = await source.fetchDetail(picked.candidate, sourceCtx);
        } catch (error) {
          ctx.log(
            `警告: 本文を取れなかったので、説明で代用します: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      const topic = Topic.parse({
        ...picked.candidate,
        ...detail,
        reason: picked.reason,
        selectedAt: now.toISOString(),
      });
      await mkdir(ctx.runDir, { recursive: true });
      await writeFile(join(ctx.runDir, TOPIC_FILE), `${JSON.stringify(topic, null, 2)}\n`);
      ctx.log(`select: ${picked.key} を選びました (${picked.method})`);

      if (ctx.dryRun) {
        ctx.log("select: dry-run なので state に記録しません");
        return outcome();
      }
      if (!deps.update) throw new Error("state に書き込めないため、選んだ題材を記録できません");
      await deps.update((data) =>
        recordSelected(data, {
          key: picked.key,
          runId: deps.runIdFor?.(picked.key) ?? ctx.runId,
          date: toDateString(now),
        }),
      );
      try {
        await inbox?.markUsed(picked.candidate.key, toDateString(now));
      } catch (error) {
        ctx.log(
          `警告: メモを「使った」にできませんでした: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      return outcome();
    },
  };
}
