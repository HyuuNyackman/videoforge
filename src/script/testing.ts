import type { LlmClient, LlmRequest } from "../llm/index.js";
import { LlmError } from "../llm/index.js";
import type { Script } from "../core/script-schema.js";
import { fixtureScript } from "./fixture.js";
import type { FactList, Outline } from "./steps.js";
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
    async generateJson() {
      const next = replies[client.calls++];
      if (next === undefined) throw new LlmError(`${id}: 返答が尽きました`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return client;
}

/** 段階に分けた台本の、決まった事実の一覧・構成・台本 (どれも `topic` の材料から作れる内容) */
export const stagedFacts: FactList = {
  facts: [
    {
      id: "f1",
      text: "小さな部品を組み合わせて画面を作る道具である",
      source: "excerpt",
      evidence: "冒頭の説明",
    },
    { id: "f2", text: "説明は A tiny widget toolkit", source: "description", evidence: "説明" },
    { id: "f3", text: "題名は acme/widget", source: "meta", evidence: "題名" },
  ],
};

const SECTION_ROLES = ["hook", "overview", "detail", "usecase", "detail", "caveat"] as const;
const BEATS = ["whatsNew", "whyNotable", "how", "example", "difference", "caveat"] as const;

export const stagedOutline: Outline = {
  sections: BEATS.map((beat, i) => ({
    id: `s${i + 1}`,
    beat,
    heading: `節 ${i + 1}`,
    factIds: beat === "difference" || beat === "caveat" ? [] : ["f1"],
    points: ["要点"],
  })),
};

/** `stagedOutline` に合う、6 つの節の台本 */
export function stagedScript(topicKey: string): Script {
  const line = (id: string, text: string) => ({ id, speaker: "narrator", text });
  return {
    ...fixtureScript(topicKey),
    sections: SECTION_ROLES.map((role, i) => ({
      id: `s${i + 1}`,
      role,
      heading: `節 ${i + 1}`,
      visual: { component: "bullets" as const, items: ["一つ目", "二つ目"] },
      lines: [line(`s${i + 1}-l1`, `${i + 1} つ目の節の、短い説明です。`)],
    })),
    shorts: {
      sectionIds: ["s4", "s5"],
      hook: line("sh-hook", "動作確認の台本を、短くお見せします。"),
      outro: line("sh-outro", "動作確認の台本は、ここまでです。"),
    },
  };
}

/** 段階の名前 (リクエストの `schemaName`) ごとに、順に返す応答を決めておくクライアント。 */
export function stagedClient(
  id: string,
  replies: Partial<Record<"facts" | "outline" | "script" | "review", (string | Error)[]>>,
): LlmClient & { calls: number; seen: LlmRequest[] } {
  const queues = Object.fromEntries(Object.entries(replies).map(([k, v]) => [k, [...v!]]));
  const client = {
    id,
    model: `${id}-model`,
    calls: 0,
    seen: [] as LlmRequest[],
    async generateJson(request: LlmRequest) {
      client.calls++;
      client.seen.push(request);
      const next = queues[request.schemaName]?.shift();
      if (next === undefined) throw new LlmError(`${id}: ${request.schemaName} の返答が尽きました`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return client;
}

/** 順調に進むときの、4 つの段階の応答 */
export function happyReplies(topicKey: string) {
  const script = stagedScript(topicKey);
  return {
    facts: [JSON.stringify(stagedFacts)],
    outline: [JSON.stringify(stagedOutline)],
    script: [JSON.stringify(script)],
    review: [JSON.stringify({ findings: [], script })],
  };
}
