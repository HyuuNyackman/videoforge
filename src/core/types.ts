import { z } from "zod";

/** 題材の種類。描画の部品 (リポジトリのカード、記事のカード) の選択に使う。 */
export const CandidateKind = z.enum(["repo", "article", "product", "news"]);
export type CandidateKind = z.infer<typeof CandidateKind>;

/**
 * ソースが集めた題材の候補 (`candidates.json` は `Candidate[]`)。
 * `key` は重複の判定に使う: リポジトリは `github:<owner>/<repo>` (小文字)、
 * 記事は正規化した URL。
 */
export const Candidate = z.object({
  key: z.string().min(1),
  kind: CandidateKind,
  /** 集めたソースの id (`github-search`・`rss`・`hn` など) */
  sourceId: z.string().min(1),
  title: z.string().min(1),
  url: z.url(),
  description: z.string().optional(),
  language: z.string().optional(),
  /** リポジトリの星の数 */
  stars: z.number().int().nonnegative().optional(),
  /** 前日からの星の増え。前日の記録がなければ近似値 */
  starsGain: z.number().nonnegative().optional(),
  publishedAt: z.iso.datetime({ offset: true }).optional(),
});
export type Candidate = z.infer<typeof Candidate>;

/**
 * 台本の材料のうち、本文 (`excerpt`) 以外のもの。ソースが取れたものだけを入れる。
 * どれも台本の元ネタで、そのまま読み上げない。
 */
export const Materials = z.object({
  /** 最新のリリースの注記 (リポジトリ) */
  latestRelease: z
    .object({
      tag: z.string(),
      name: z.string().optional(),
      publishedAt: z.string().optional(),
      body: z.string(),
    })
    .optional(),
  /** 主な言語と、コードの量に対する割合 (%)。多い順 */
  languages: z.array(z.object({ name: z.string(), percent: z.number() })).optional(),
  /** リポジトリの最上位の項目の名前 (ディレクトリは末尾に `/`) */
  topLevelEntries: z.array(z.string()).optional(),
  /** 記事の本文 (GitHub Blog・Qiita)。台本の段階が取って材料に入れるだけで、`topic.json` には書かない */
  articleBody: z.string().optional(),
  /**
   * 手元のメモ (Inbox) の本文。手元の実行で `--inbox-body` を付けたときだけ、台本の段階が読んで材料に入れる。
   * `topic.json` や、ほかのファイルには書かない。
   */
  memoBody: z.string().optional(),
});
export type Materials = z.infer<typeof Materials>;

/** 題材の本文まわりの情報。`Source.fetchDetail` が返す。 */
export const TopicDetail = z.object({
  /** README や記事の抜粋。台本の元ネタで、そのまま読み上げない */
  excerpt: z.string(),
  license: z.string().optional(),
  /** 抜粋のほかの材料。なければ省く */
  materials: Materials.optional(),
});
export type TopicDetail = z.infer<typeof TopicDetail>;

/** 選んだ題材 (`topic.json`)。 */
export const Topic = Candidate.extend(TopicDetail.shape).extend({
  /** 選んだ理由 (LLM で選んだときの説明、または点数の 1 位) */
  reason: z.string().optional(),
  selectedAt: z.iso.datetime({ offset: true }),
});
export type Topic = z.infer<typeof Topic>;

/** 段階の名前。実行の順に並べる。 */
export const STAGE_NAMES = [
  "collect",
  "select",
  "script",
  "synth",
  "render",
  "plan",
  "upload",
  "record",
] as const;
export type StageName = (typeof STAGE_NAMES)[number];

/** 生成のワークフローで動かす段階 (`vf generate`) */
export const GENERATE_STAGES: readonly StageName[] = STAGE_NAMES.slice(0, 6);
/** 投稿のワークフローで動かす段階 (`vf publish`) */
export const PUBLISH_STAGES: readonly StageName[] = STAGE_NAMES.slice(6);

export function isStageName(value: string): value is StageName {
  return (STAGE_NAMES as readonly string[]).includes(value);
}
