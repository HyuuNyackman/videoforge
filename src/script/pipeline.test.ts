import { describe, expect, it } from "vitest";
import { LlmError, LlmUsage, withRetry } from "../llm/index.js";
import { DEFAULT_MAX_CALLS_PER_MODEL, DEFAULT_MAX_CALLS_PER_RUN } from "../llm/models.js";
import { QuotaExhaustedError, ScriptGenerationError } from "./generate.js";
import { generateStagedScript } from "./pipeline.js";
import {
  emptyDictionary,
  happyReplies,
  stagedClient,
  stagedFacts,
  stagedOutline,
  stagedScript,
  topic,
} from "./testing.js";

const replies = happyReplies(topic.key);
const run = (clients: Parameters<typeof generateStagedScript>[0]["clients"], extra = {}) =>
  generateStagedScript({ clients, topic, dictionary: emptyDictionary, ...extra });

describe("generateStagedScript", () => {
  it("順調なら 4 回 (事実・構成・台本・見直し) で、各段階の出力を返す", async () => {
    const client = stagedClient("gemini", replies);
    const result = await run([client]);
    expect(client.calls).toBe(4);
    expect(client.seen.map((r) => r.schemaName)).toEqual(["facts", "outline", "script", "review"]);
    expect(result.attempts).toBe(4);
    expect(result.stageAttempts).toEqual({ facts: 1, outline: 1, write: 1, review: 1 });
    expect(result.facts).toEqual(stagedFacts);
    expect(result.outline).toEqual(stagedOutline);
    expect(result.review).toEqual({ findings: [], applied: true });
    expect(result.promptVersion).toBe("script-5");
    expect(result.script.sections.map((s) => s.role)).toEqual([
      "hook",
      "overview",
      "detail",
      "usecase",
      "detail",
      "caveat",
    ]);
  });

  it("前の段階の出力を、次の段階のプロンプトに渡す", async () => {
    const client = stagedClient("gemini", replies);
    await run([client]);
    const [facts, outline, write, review] = client.seen.map((r) => r.prompt);
    expect(facts).toContain("[excerpt]");
    expect(outline).toContain("f1 [excerpt]");
    expect(outline).toContain("whatsNew");
    expect(write).toContain("beat=example");
    expect(write).toContain("事実 f1:");
    expect(review).toContain("<draft>");
  });

  it("構成の節がそろわないと、問題を添えて作り直す", async () => {
    const broken = structuredClone(stagedOutline);
    broken.sections[3]!.beat = "how"; // example が欠ける
    const client = stagedClient("gemini", {
      ...replies,
      outline: [JSON.stringify(broken), JSON.stringify(stagedOutline)],
    });
    const result = await run([client]);
    const prompts = client.seen.filter((r) => r.schemaName === "outline").map((r) => r.prompt);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).not.toContain("前回の出力の問題");
    expect(prompts[1]).toContain("節の型は、この順に");
    expect(result.stageAttempts.outline).toBe(2);
    expect(result.outline).toEqual(stagedOutline);
  });

  it("材料にない種類を出典にした事実の一覧は作り直しになる", async () => {
    const bad = {
      facts: stagedFacts.facts.map((fact, i) => (i === 0 ? { ...fact, source: "release" } : fact)),
    };
    const client = stagedClient("gemini", {
      ...replies,
      facts: [JSON.stringify(bad), JSON.stringify(stagedFacts)],
    });
    await run([client]);
    const prompts = client.seen.filter((r) => r.schemaName === "facts").map((r) => r.prompt);
    expect(prompts[1]).toContain("材料にない種類 (release)");
  });

  it("書いた台本の節が構成と合わないと作り直す", async () => {
    const short = stagedScript(topic.key);
    short.sections = short.sections.slice(0, 4);
    short.shorts.sectionIds = ["s3", "s4"];
    const client = stagedClient("gemini", {
      ...replies,
      script: [JSON.stringify(short), JSON.stringify(stagedScript(topic.key))],
    });
    const result = await run([client]);
    const prompts = client.seen.filter((r) => r.schemaName === "script").map((r) => r.prompt);
    expect(prompts[1]).toContain("節の並びが構成と違います");
    expect(result.stageAttempts.write).toBe(2);
  });

  describe("見直し", () => {
    const withClaim = () => {
      const draft = stagedScript(topic.key);
      draft.sections[1]!.lines[0]!.text = "利用者は 5000 人を超えています。";
      return draft;
    };

    it("材料にない数字が指摘され、直った台本が使われる", async () => {
      const draft = withClaim();
      const fixed = stagedScript(topic.key);
      fixed.sections[1]!.lines[0]!.text = "利用者の数は、材料からは分かりません。";
      const client = stagedClient("gemini", {
        ...replies,
        script: [JSON.stringify(draft)],
        review: [
          JSON.stringify({
            findings: [{ kind: "unsupported-number", where: "s2-l1", note: "5000 は材料にない" }],
            script: fixed,
          }),
        ],
      });
      const result = await run([client]);
      // 見直しには、材料にない数字の候補が渡る
      const reviewPrompt = client.seen.find((r) => r.schemaName === "review")!.prompt;
      expect(reviewPrompt).toContain("5000");
      expect(reviewPrompt).toContain("<draft>");
      expect(result.draft.sections[1]!.lines[0]!.text).toContain("5000");
      expect(result.script.sections[1]!.lines[0]!.text).toBe(
        "利用者の数は、材料からは分かりません。",
      );
      expect(result.review.applied).toBe(true);
      expect(result.review.findings).toEqual([
        { kind: "unsupported-number", where: "s2-l1", note: "5000 は材料にない" },
      ]);
      expect(result.ungroundedNumbers).toEqual([]);
    });

    it("直し切れなかった数字は、最終の台本の疑いとして残す", async () => {
      const draft = withClaim();
      const client = stagedClient("gemini", {
        ...replies,
        script: [JSON.stringify(draft)],
        review: [JSON.stringify({ findings: [], script: draft })],
      });
      const result = await run([client]);
      expect(result.ungroundedNumbers).toEqual(["5000"]);
    });

    it("見直しの台本が検査 (写し・侮辱の語) に落ちたら作り直し、通ったものを使う", async () => {
      const insulting = stagedScript(topic.key);
      insulting.sections[2]!.lines[0]!.text = "作者は無能なので使えません。";
      const good = stagedScript(topic.key);
      good.sections[2]!.lines[0]!.text = "向かない場面もあります。";
      const client = stagedClient("gemini", {
        ...replies,
        review: [
          JSON.stringify({ findings: [], script: insulting }),
          JSON.stringify({ findings: [], script: good }),
        ],
      });
      const result = await run([client], { policy: { insultTerms: ["無能"] } });
      const prompts = client.seen.filter((r) => r.schemaName === "review").map((r) => r.prompt);
      expect(prompts[1]).toContain("無能");
      expect(result.script.sections[2]!.lines[0]!.text).toBe("向かない場面もあります。");
      expect(result.stageAttempts.review).toBe(2);
    });

    it("見直しがどのモデルでも通らなければ、検査を通った下書きを使う", async () => {
      const client = stagedClient("gemini", {
        ...replies,
        review: [new LlmError("HTTP 500")],
      });
      const result = await run([client]);
      expect(result.review.applied).toBe(false);
      expect(result.review.skippedReason).toContain("見直し");
      expect(result.script.sections).toHaveLength(6);
      expect(result.warnings.some((w) => w.includes("下書きを使いました"))).toBe(true);
      expect(result.stageAttempts.review).toBe(1);
    });

    it("見直しの時点で無料枠が尽きていても、下書きで進む", async () => {
      const exhausted = new LlmError("HTTP 429", { status: 429, quota: "exhausted" });
      const client = stagedClient("gemini", { ...replies, review: [exhausted] });
      const result = await run([client]);
      expect(result.review.applied).toBe(false);
    });
  });

  describe("モデルの切り替え", () => {
    it("成功したモデルから次の段階を始める (落ちたモデルを呼び直さない)", async () => {
      const first = stagedClient("a", { facts: [new LlmError("HTTP 400")] });
      const second = stagedClient("b", replies);
      const result = await run([first, second]);
      expect(first.calls).toBe(1);
      expect(second.calls).toBe(4);
      expect(result.client).toBe("b");
    });

    it("事実の段階が全部失敗したら、その段階の名前で失敗する", async () => {
      const a = stagedClient("a", { facts: [new LlmError("HTTP 500")] });
      const error = await run([a]).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScriptGenerationError);
      expect((error as Error).message).toContain("事実の一覧を作れませんでした");
    });

    it("事実の段階で全モデルが使い切りなら、使い切りのエラー", async () => {
      const exhausted = new LlmError("HTTP 429", { status: 429, quota: "exhausted" });
      const error = await run([stagedClient("a", { facts: [exhausted] })]).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(QuotaExhaustedError);
    });
  });

  describe("LLM の回数", () => {
    const bad = "{}";
    const wrapped = (usage: LlmUsage, client = stagedClient("gemini", replies)) => ({
      client,
      wrapper: withRetry(client, {
        policy: { retryWaitMs: 0, rounds: 1, roundGapMs: 0 },
        usage,
        sleep: async () => {},
      }),
    });

    it("順調なら 4 回。選定の 1 回を足しても、回数の上限の中に収まる", async () => {
      const usage = new LlmUsage(DEFAULT_MAX_CALLS_PER_RUN, undefined, DEFAULT_MAX_CALLS_PER_MODEL);
      const { wrapper } = wrapped(usage);
      await run([wrapper]);
      expect(usage.calls).toBe(4);
      expect(usage.calls + 1).toBeLessThanOrEqual(DEFAULT_MAX_CALLS_PER_RUN);
    });

    it("4 つの段階がすべて 1 回ずつ作り直しになっても、1 つのモデルの上限 (8 回) に収まる", async () => {
      const usage = new LlmUsage(DEFAULT_MAX_CALLS_PER_RUN, undefined, DEFAULT_MAX_CALLS_PER_MODEL);
      const client = stagedClient("gemini", {
        facts: [bad, replies.facts[0]!],
        outline: [bad, replies.outline[0]!],
        script: [bad, replies.script[0]!],
        review: [bad, replies.review[0]!],
      });
      const { wrapper } = wrapped(usage, client);
      const result = await run([wrapper]);
      expect(result.attempts).toBe(8);
      expect(usage.calls).toBe(8);
      expect(usage.callsFor("gemini-model")).toBeLessThanOrEqual(DEFAULT_MAX_CALLS_PER_MODEL);
      expect(result.review.applied).toBe(true);
    });

    it("実行の上限の見積もり: 選定 1 回 + 4 段階の作り直しを含む最大 8 回が、上限に収まる", () => {
      expect(1 + 4 * 2).toBeLessThanOrEqual(DEFAULT_MAX_CALLS_PER_RUN);
    });

    it("上限に達して見直しを呼べなくなっても、下書きで終わる", async () => {
      const usage = new LlmUsage(3);
      const { wrapper } = wrapped(usage);
      const result = await run([wrapper]);
      expect(usage.calls).toBe(3);
      expect(result.review.applied).toBe(false);
    });
  });
});
