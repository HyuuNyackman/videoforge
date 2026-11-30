import type { Candidate } from "../core/index.js";
import type { Source, SourceContext } from "./types.js";

export interface SourceFailure {
  sourceId: string;
  message: string;
}

export interface CollectResult {
  candidates: Candidate[];
  failures: SourceFailure[];
}

/**
 * ソースを並べて呼び、候補をまとめる。1 つのソースが失敗しても、ほかのソースの
 * 候補で続ける (失敗は警告に残し、`failures` で返す)。重複はここでは外さない。
 */
export async function collectCandidates(
  sources: readonly Source[],
  ctx: SourceContext,
): Promise<CollectResult> {
  const settled = await Promise.allSettled(sources.map((source) => source.fetchCandidates(ctx)));
  const candidates: Candidate[] = [];
  const failures: SourceFailure[] = [];
  settled.forEach((result, index) => {
    const sourceId = sources[index]!.id;
    if (result.status === "fulfilled") {
      candidates.push(...result.value);
      return;
    }
    const reason: unknown = result.reason;
    const message = reason instanceof Error ? reason.message : String(reason);
    failures.push({ sourceId, message });
    ctx.warn(`ソース ${sourceId} が失敗しました: ${message}`);
  });
  return { candidates, failures };
}
