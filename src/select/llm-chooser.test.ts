import { describe, expect, it, vi } from "vitest";
import type { Candidate } from "../core/index.js";
import { LlmError, type LlmClient, type LlmRequest } from "../llm/index.js";
import { createLlmTopicChooser } from "./llm-chooser.js";
import { selectTopic } from "./select.js";

const candidates: Candidate[] = [
  {
    key: "github:a/one",
    kind: "repo",
    sourceId: "github-search",
    title: "a/one",
    url: "https://github.com/a/one",
    stars: 10,
  },
  {
    key: "github:b/two",
    kind: "repo",
    sourceId: "github-search",
    title: "b/two",
    url: "https://github.com/b/two",
    stars: 5,
  },
];

function client(id: string, reply: string | Error, seen: LlmRequest[] = []): LlmClient {
  return {
    id,
    model: `${id}-m`,
    async generateJson(request) {
      seen.push(request);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

const answer = (key: string) => JSON.stringify({ key, reason: "理由" });

describe("createLlmTopicChooser", () => {
  it("答えを返し、スキーマの key を候補に限る", async () => {
    const seen: LlmRequest[] = [];
    const chooser = createLlmTopicChooser([client("gemini", answer("github:b/two"), seen)]);
    expect(await chooser.choose({ candidates })).toEqual({ key: "github:b/two", reason: "理由" });
    const properties = seen[0]!.jsonSchema.properties as { key: { enum: string[] } };
    expect(properties.key.enum).toEqual(["github:a/one", "github:b/two"]);
  });

  it("候補が多いときは、スキーマの enum を外す (key は受け取ったあとに検証する)", async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...candidates[0]!,
      key: `github:a/r${i}`,
    }));
    const seen: LlmRequest[] = [];
    const chooser = createLlmTopicChooser([client("gemini", answer("github:a/r3"), seen)]);
    expect(await chooser.choose({ candidates: many })).toMatchObject({ key: "github:a/r3" });
    const properties = seen[0]!.jsonSchema.properties as { key: Record<string, unknown> };
    expect(properties.key).toEqual({ type: "string" });
  });

  it("1 つ目が失敗しても、次のクライアントで選ぶ", async () => {
    const chooser = createLlmTopicChooser([
      client("gemini", new LlmError("HTTP 503")),
      client("groq", answer("github:a/one")),
    ]);
    expect(await chooser.choose({ candidates })).toMatchObject({ key: "github:a/one" });
  });

  it("候補にない key や壊れた答えは次へ回し、全部だめなら投げる", async () => {
    const chooser = createLlmTopicChooser([
      client("gemini", answer("github:x/none")),
      client("groq", "not json"),
    ]);
    await expect(chooser.choose({ candidates })).rejects.toThrow(/LLM で選べませんでした/);
  });

  it("選定は、全部失敗したら点数の 1 位に戻る", async () => {
    const chooser = createLlmTopicChooser([client("gemini", new LlmError("down"))]);
    const result = await selectTopic({
      candidates,
      history: [],
      exclude: { keywords: [], owners: [], keys: [], domains: [] },
      dedupe: { publishedDays: 90, selectedDays: 3 },
      today: "2026-11-30",
      now: new Date("2026-11-30T00:00:00Z"),
      chooser,
    });
    expect(result.method).toBe("score");
  });

  it("同じ Gemini の 1 つ目のモデルが上限 (429) で落ちたら、2 つ目のモデルで選ぶ", async () => {
    const first = {
      ...client("gemini", new LlmError("Gemini: HTTP 429")),
      model: "gemini-3.8-flash",
    };
    const second = { ...client("gemini", answer("github:b/two")), model: "gemini-3.6-flash" };
    const choice = await createLlmTopicChooser([first, second]).choose({ candidates });
    expect(choice).toMatchObject({ key: "github:b/two" });
  });

  it("全部落ちたときのエラーに、モデル名が入る", async () => {
    const a = { ...client("gemini", new LlmError("HTTP 429")), model: "gemini-3.8-flash" };
    const b = { ...client("gemini", new LlmError("HTTP 503")), model: "gemini-3.6-flash" };
    await expect(createLlmTopicChooser([a, b]).choose({ candidates })).rejects.toThrow(
      /gemini-3\.8-flash.*gemini-3\.6-flash/s,
    );
  });

  it("指示に、不正なソフトや星の水増しを選ばないことが入る", async () => {
    const generateJson = vi.fn(async () => JSON.stringify({ key: "github:b/two", reason: "r" }));
    const c = { ...client("gemini", answer("github:b/two")), generateJson };
    await createLlmTopicChooser([c]).choose({ candidates });
    const call = generateJson.mock.calls[0] as unknown as [{ system: string }];
    expect(call[0].system).toContain("星の水増し");
  });

  it("指示に、政治・宗教・思想の題材と技術の規制のニュースを選ばないことが入る", async () => {
    const generateJson = vi.fn(async () => JSON.stringify({ key: "github:b/two", reason: "r" }));
    const c = { ...client("gemini", answer("github:b/two")), generateJson };
    await createLlmTopicChooser([c]).choose({ candidates });
    const call = generateJson.mock.calls[0] as unknown as [{ system: string }];
    expect(call[0].system).toContain("政治");
    expect(call[0].system).toContain("宗教");
    expect(call[0].system).toContain("規制");
  });
});
