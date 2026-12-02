import type { LlmUsage } from "../llm/index.js";
import { dirname, join } from "node:path";
import type { Source } from "../sources/index.js";
import {
  createGithubSource,
  createGithubFactsLoader,
  type ReadmeCache,
  createHnSource,
  createRssSource,
  loadFeedsConfig,
  loadGithubConfig,
} from "../sources/index.js";
import { StateStore, type StateData } from "../state/index.js";
import { loadExcludeConfig } from "./exclude.js";
import { loadVetConfig } from "./vet.js";
import { createCollectStage, createSelectStage, type SelectDeps } from "./stages.js";
import type { TopicChooser } from "./model.js";
import type { StageDefinition } from "../core/index.js";

type Env = Record<string, string | undefined>;

/**
 * state の置き場所。`STATE_REMOTE` があればそれ、なければ Actions の
 * `GITHUB_REPOSITORY` と `GITHUB_TOKEN` から作る。どちらもなければ undefined。
 */
export function stateStoreFromEnv(env: Env): StateStore | undefined {
  const remote =
    env.STATE_REMOTE ??
    (env.GITHUB_REPOSITORY && env.GITHUB_TOKEN
      ? `https://x-access-token:${env.GITHUB_TOKEN}@github.com/${env.GITHUB_REPOSITORY}.git`
      : undefined);
  return remote ? new StateStore({ remote }) : undefined;
}

export interface SelectRuntimeOptions {
  env: Env;
  /** `config/videoforge.json` のパス。ほかの設定は同じディレクトリから読む */
  configPath: string;
  chooser?: TopicChooser | undefined;
  /** 選定で使った LLM の回数を `manifest.json` に残すための記録 */
  usage?: LlmUsage | undefined;
  now?: () => Date;
  fetch?: typeof fetch;
  store?: Pick<StateStore, "read" | "update"> | undefined;
  /** 題材から実行の ID を決める関数 (`SelectDeps.runIdFor`) */
  runIdFor?: ((topicKey: string) => string) | undefined;
}

/** 実行の設定から、collect と select の段階を作る。ファイルは段階の実行時に読む。 */
export function createSelectStages(options: SelectRuntimeOptions): {
  collect: StageDefinition;
  select: StageDefinition;
} {
  const configDir = dirname(options.configPath);
  const store = options.store ?? stateStoreFromEnv(options.env);
  const emptyStore = { read: async (): Promise<StateData> => ({ history: [], snapshots: [] }) };

  // 足切りで取った README を、選んだあとの本文の取得で使い回す
  const readmeCache: ReadmeCache = new Map();

  const deps: SelectDeps = {
    sources: async (ctx) => {
      if (!store && !ctx.dryRun) {
        throw new Error(
          "state の置き場所がありません (STATE_REMOTE か GITHUB_REPOSITORY と GITHUB_TOKEN)",
        );
      }
      // dry-run では、星のスナップショットも書かない
      const github = {
        read: () => (store ?? emptyStore).read(),
        update: async (mutate: (data: StateData) => void) => {
          if (!ctx.dryRun && store) await store.update(mutate);
        },
      };
      const sources: Source[] = [];
      for (const id of ctx.config.sources) {
        if (id === "github-search") {
          sources.push(
            createGithubSource({
              config: await loadGithubConfig(join(configDir, "github.json")),
              store: github,
              token: options.env.GITHUB_TOKEN,
              readmeCache,
              ...(options.now ? { now: options.now } : {}),
            }),
          );
        } else if (id === "rss") {
          sources.push(
            createRssSource({ config: await loadFeedsConfig(join(configDir, "feeds.json")) }),
          );
        } else {
          sources.push(createHnSource());
        }
      }
      return sources;
    },
    readHistory: async () => (await (store ?? emptyStore).read()).history,
    ...(store ? { update: (mutate: (data: StateData) => void) => store.update(mutate) } : {}),
    loadExclude: () => loadExcludeConfig(join(configDir, "exclude.json")),
    loadVet: () => loadVetConfig(join(configDir, "vet.json")),
    factsLoader: (ctx) =>
      createGithubFactsLoader({ token: options.env.GITHUB_TOKEN, ctx, readmeCache }),
    chooser: options.chooser,
    usage: options.usage,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.runIdFor ? { runIdFor: options.runIdFor } : {}),
  };
  return { collect: createCollectStage(deps), select: createSelectStage(deps) };
}
