import type { Candidate, TopicDetail } from "../core/index.js";

/** ソースが外に出るときに使うものをまとめた入れ物。テストでは差し替える。 */
export interface SourceContext {
  /** HTTP の呼び出し。テストでは記録した応答を返すものを渡す */
  fetch: typeof fetch;
  /** 警告を出す (壊れた項目を飛ばしたときなど)。秘密情報は渡さない */
  warn: (message: string) => void;
  signal?: AbortSignal;
}

/** 題材のソース。種類を足すときは、これを実装して設定に足す。 */
export interface Source {
  /** `Candidate.sourceId` に入る id (`github-search`・`rss`・`hn` など) */
  id: string;
  fetchCandidates(ctx: SourceContext): Promise<Candidate[]>;
  fetchDetail(candidate: Candidate, ctx: SourceContext): Promise<TopicDetail>;
}
