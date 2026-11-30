import type { PublishPlan } from "./metadata.js";

/** テスト用の投稿の入力。 */
export function samplePlan(overrides: Record<string, unknown> = {}): PublishPlan {
  return {
    schemaVersion: 1,
    topicKey: "github:owner/repo",
    titles: { landscape: "新しいライブラリを解説", shorts: "30 秒で分かる新ライブラリ" },
    summary: "新しいライブラリの概要です。",
    tags: ["技術", "OSS"],
    sources: [{ title: "owner/repo", url: "https://github.com/owner/repo" }],
    credits: ["VOICEVOX:ずんだもん"],
    ...overrides,
  } as PublishPlan;
}
