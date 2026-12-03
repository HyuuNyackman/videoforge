import { describe, expect, it } from "vitest";
import { llmStageClientsFromEnv, LlmUsage } from "../llm/index.js";
import { generateStagedScript } from "./pipeline.js";
import { emptyDictionary, happyReplies, topic } from "./testing.js";

const replies = Object.fromEntries(
  Object.entries(happyReplies(topic.key)).map(([stage, list]) => [stage, list[0]!]),
) as Record<"facts" | "outline" | "script" | "review", string>;
const STAGES = ["facts", "outline", "script", "review"] as const;

/**
 * Gemini と Claude の `fetch` のモック (本物の API は呼ばない)。
 * Gemini は、モデルごとに「何回目の呼び出しか」で成功か失敗かを決める。段は、呼び出しの順 (事実・構成・台本・見直し)。
 * 呼ばれたモデルは `called` に、順に残る。
 */
function setup(gemini: Record<string, (number | "ok")[]>, options: { sonnetFails?: boolean } = {}) {
  const called: string[] = [];
  const seen: Record<string, number> = {};
  const geminiFetch = async (url: string) => {
    const model = /models\/([^:]+):/.exec(url)?.[1] ?? "";
    called.push(model);
    const n = (seen[model] = (seen[model] ?? 0) + 1);
    const plan = gemini[model]?.[n - 1] ?? 500;
    if (plan !== "ok") return new Response("{}", { status: plan });
    // 台本を書く段の応答は、どのモデルでも同じ台本。段は、ここまでの成功の数で決まる
    const stage = STAGES[successes++]!;
    return new Response(
      JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: replies[stage] }] } }],
      }),
    );
  };
  let successes = 0;
  const claudeFetch = async (_url: string, init: RequestInit) => {
    const model = (JSON.parse(init.body as string) as { model: string }).model;
    called.push(model);
    if (options.sonnetFails && model === "claude-sonnet-5-5") {
      return new Response(
        JSON.stringify({ type: "error", error: { type: "api_error", message: "x" } }),
        {
          status: 529,
          headers: { "content-type": "application/json" },
        },
      );
    }
    const stage = STAGES[successes++]!;
    return new Response(
      JSON.stringify({
        id: "m",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: replies[stage] }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
      { headers: { "content-type": "application/json" } },
    );
  };
  const run = (env: Record<string, string>) => {
    const usage = new LlmUsage(20);
    const all = llmStageClientsFromEnv(env, { fetch: geminiFetch, claudeFetch, usage });
    return generateStagedScript({
      clients: all.default,
      stageClients: {
        facts: all.default,
        outline: all.default,
        write: all.stages.write ?? all.default,
        review: all.default,
      },
      topic,
      dictionary: emptyDictionary,
    });
  };
  return { called, run };
}

const env = { GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" };
const H = "gemini-4-hydrogen";
const G = "gemini-3.8-flash";
const SONNET = "claude-sonnet-5-5";

describe("段ごとのモデルの順", () => {
  it("すべて Gemini 4 が通れば、Sonnet も Haiku も呼ばない", async () => {
    const t = setup({ [H]: ["ok", "ok", "ok", "ok"] });
    await t.run(env);
    expect(t.called).toEqual([H, H, H, H]);
  });

  it("文を書く段で Gemini 4 が 503 のとき、Sonnet が呼ばれる。見直しでは Sonnet は呼ばれない", async () => {
    // 失敗した Gemini 4 は、後の段 (見直し) では順の最後に回る
    const t = setup({ [H]: ["ok", "ok", 503], [G]: ["ok"] });
    await t.run(env);
    expect(t.called).toEqual([H, H, H, SONNET, G]);
  });

  it("文を書く以外の段 (事実) で Gemini 4 が 503 のときは、Gemini 3.8 に回る。Sonnet が呼ばれるのは文を書く段だけ", async () => {
    const t = setup({ [H]: [503], [G]: ["ok", "ok", "ok"] });
    await t.run(env);
    expect(t.called).toEqual([H, G, G, SONNET, G]);
    expect(t.called.filter((m) => m === SONNET)).toHaveLength(1);
    expect(t.called).not.toContain("claude-haiku-5-5");
  });

  it("文を書く段で Gemini 4 と Sonnet が落ちたら、次は Gemini 3.8", async () => {
    const t = setup({ [H]: ["ok", "ok", 503], [G]: ["ok", "ok"] }, { sonnetFails: true });
    await t.run(env);
    expect(t.called).toEqual([H, H, H, SONNET, G, G]);
  });

  it("ANTHROPIC_API_KEY がなければ、Claude の 2 つ (Sonnet・Haiku) を飛ばす", async () => {
    const t = setup({ [H]: ["ok", "ok", 503], [G]: ["ok", "ok"] });
    await t.run({ GEMINI_API_KEY: "g" });
    expect(t.called.some((m) => m.startsWith("claude-"))).toBe(false);
    expect(t.called).toEqual([H, H, H, G, G]);
  });

  it("設定で段ごとの順を変えられる", () => {
    const all = llmStageClientsFromEnv(env, {
      settings: { stageModelOrder: { review: ["claude-haiku-5-5"] } },
    });
    expect(all.stages.review?.map((c) => c.model)).toEqual(["claude-haiku-5-5"]);
    expect(all.stages.write).toBeUndefined();
    expect(all.default.map((c) => c.model)).toEqual([H, G, "claude-haiku-5-5"]);
  });

  it("既定の文を書く段は Gemini 4 → Sonnet → Gemini 3.8 → Haiku、ほかは Sonnet を含まない", () => {
    const all = llmStageClientsFromEnv(env);
    expect(all.stages.write?.map((c) => c.model)).toEqual([
      H,
      "claude-sonnet-5-5",
      G,
      "claude-haiku-5-5",
    ]);
    expect(all.default.map((c) => c.model)).toEqual([H, G, "claude-haiku-5-5"]);
    expect(Object.keys(all.stages)).toEqual(["write"]);
  });
});
