import type { LlmClient, LlmRequest } from "../llm/index.js";
import { LlmError } from "../llm/index.js";
import type { Topic } from "../core/types.js";
import type { PronunciationDictionary } from "../speech/dictionary/index.js";

export const topic: Topic = {
  key: "github:acme/widget",
  kind: "repo",
  sourceId: "github-search",
  title: "acme/widget",
  url: "https://github.com/acme/widget",
  description: "A tiny widget toolkit",
  excerpt: "Widget は、小さな部品を組み合わせて画面を作るための道具です。",
  selectedAt: "2026-11-30T00:00:00+09:00",
};

export const emptyDictionary: PronunciationDictionary = { version: 1, entries: [] };

/** 順に返す文字列 (または投げるエラー) を決めておくモック。呼ばれた回数も数える。 */
export function mockClient(id: string, replies: (string | Error)[]): LlmClient & { calls: number } {
  const client = {
    id,
    model: `${id}-model`,
    calls: 0,
    async generateJson(_request: LlmRequest) {
      const next = replies[client.calls++];
      if (next === undefined) throw new LlmError(`${id}: 返答が尽きました`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return client;
}
