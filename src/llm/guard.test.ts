import { describe, expect, it, vi } from "vitest";
import {
  LlmError,
  LlmUsage,
  llmSince,
  withLimits,
  type LlmClient,
  type LlmRequest,
} from "./index.js";

const request = { system: "s", prompt: "p", jsonSchema: {}, schemaName: "x" };

const unavailable = () => new LlmError("Gemini: HTTP 503", { status: 503 });
const badRequest = () => new LlmError("Gemini: HTTP 400", { status: 400 });

/** `replies` を順に返すクライアントを、上限つきで包む */
function setup(replies: (string | LlmError)[], maxCalls = 16, maxTotalMs = 1_500_000) {
  const requests: LlmRequest[] = [];
  let calls = 0;
  const inner: LlmClient = {
    id: "gemini",
    model: "m1",
    async generateJson(req) {
      requests.push(req);
      const next = replies[calls++];
      if (next === undefined) throw new Error("返答が尽きました");
      if (next instanceof LlmError) throw next;
      return next;
    },
  };
  const usage = new LlmUsage(maxCalls, maxTotalMs);
  const client = withLimits(inner, { usage, log: vi.fn() });
  return { client, usage, requests, calls: () => calls };
}

describe("withLimits", () => {
  it("成功したら、回数とモデルを記録する", async () => {
    const t = setup(["ok"]);
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.usage.calls).toBe(1);
    expect(t.usage.lastModel).toBe("m1");
  });

  it("503・429・通信の失敗は、同じモデルでやり直さず、待たずにすぐ投げる", async () => {
    for (const error of [
      unavailable(),
      new LlmError("HTTP 429", { status: 429, quota: "rate" }),
      new LlmError("通信に失敗しました"),
    ]) {
      const t = setup([error, "ok"]);
      await expect(t.client.generateJson(request)).rejects.toBe(error);
      expect(t.calls()).toBe(1);
      expect(t.usage.calls).toBe(1);
    }
  });

  it("400 もすぐ投げる", async () => {
    const t = setup([badRequest(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 400/);
    expect(t.calls()).toBe(1);
  });

  it("時間の合計の上限に達したら、呼ばずに投げる", async () => {
    const t = setup(["ok"], 16, 1000);
    t.usage.elapsedMs = 1000;
    await expect(t.client.generateJson(request)).rejects.toThrow(/時間の合計の上限/);
    expect(t.calls()).toBe(0);
  });

  it("呼ぶ回数の上限に達したら、呼ばずに投げる", async () => {
    const t = setup(["ok", "ok"], 1);
    await t.client.generateJson(request);
    await expect(t.client.generateJson(request)).rejects.toThrow(/上限 \(1\)/);
    expect(t.calls()).toBe(1);
  });
});

const schemaRejected = () =>
  new LlmError("Gemini: HTTP 400 too many states", { status: 400, schemaRejected: true });

describe("withLimits: スキーマの 400", () => {
  it("同じモデルへ JSON モードで 1 回だけ送り直す (呼んだ回数には数える)", async () => {
    const t = setup([schemaRejected(), "ok"]);
    const before = t.usage.snapshot();
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.requests.map((r) => r.responseMode)).toEqual([undefined, "json"]);
    expect(llmSince(t.usage, before)).toEqual({
      model: "m1",
      models: ["m1"],
      schemaForm: "json",
      jsonModeFallbacks: 1,
      calls: 2,
    });
  });

  it("JSON モードでも 400 なら、それ以上は送り直さない", async () => {
    const t = setup([schemaRejected(), schemaRejected(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 400/);
    expect(t.calls()).toBe(2);
  });

  it("JSON モードの 503 は、やり直さず投げる", async () => {
    const t = setup([schemaRejected(), unavailable(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 503/);
    expect(t.calls()).toBe(2);
  });

  it("断られたスキーマは、次の呼び出しから最初から JSON モードで送る", async () => {
    const t = setup([schemaRejected(), "a", "b"]);
    await t.client.generateJson(request);
    await t.client.generateJson(request);
    expect(t.requests.map((r) => r.responseMode)).toEqual([undefined, "json", "json"]);
    expect(t.usage.jsonModeFallbacks).toBe(1);
  });

  it("呼ぶ回数の上限は、JSON モードへの送り直しも数える", async () => {
    const t = setup([schemaRejected(), "ok"], 1);
    await expect(t.client.generateJson(request)).rejects.toThrow(/上限 \(1\)/);
  });
});

describe("llmSince", () => {
  it("段階の前からの回数と、成功したモデルを返す", async () => {
    const t = setup(["ok"]);
    const before = t.usage.snapshot();
    await t.client.generateJson(request);
    expect(llmSince(t.usage, before)).toEqual({
      model: "m1",
      models: ["m1"],
      schemaForm: "schema",
      calls: 1,
    });
  });

  it("呼んでいなければ undefined、成功がなければ model を省く", async () => {
    const t = setup([badRequest()]);
    const before = t.usage.snapshot();
    expect(llmSince(t.usage, before)).toBeUndefined();
    await t.client.generateJson(request).catch(() => {});
    expect(llmSince(t.usage, before)).toEqual({ calls: 1 });
  });

  it("Claude のトークン数は、段階の前からの増えた分を出す", () => {
    const usage = new LlmUsage(16);
    usage.addTokens(100, 20);
    const before = usage.snapshot();
    usage.calls++;
    usage.addTokens(1000, 300);
    expect(llmSince(usage, before)).toEqual({ tokens: { input: 1000, output: 300 }, calls: 1 });
  });
});

/** 429 の本文から作る、使い切りのエラー */
const exhausted = () => new LlmError("Gemini: HTTP 429", { status: 429, quota: "exhausted" });

describe("withLimits: 429 の見分け", () => {
  it("1 日の使い切りは、投げて、同じモデルを次から呼ばない", async () => {
    const t = setup([exhausted(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 429/);
    expect(t.calls()).toBe(1);
    expect(t.usage.exhaustedModels.has("m1")).toBe(true);
    // 次の段階でも、API を呼ばず、回数にも数えない
    const error: unknown = await t.client.generateJson(request).catch((e: unknown) => e);
    expect((error as LlmError).quota).toBe("exhausted");
    expect(t.calls()).toBe(1);
    expect(t.usage.calls).toBe(1);
  });

  it("飛ばしたモデルは llmSince の quotaExhausted に残る", async () => {
    const t = setup([exhausted()]);
    const before = t.usage.snapshot();
    await t.client.generateJson(request).catch(() => {});
    await t.client.generateJson(request).catch(() => {});
    expect(llmSince(t.usage, before)).toEqual({ quotaExhausted: ["m1"], calls: 1 });
  });
});

describe("LlmUsage: 回数の上限は、実際に API を呼んだ回数", () => {
  it("使い切りで飛ばした呼び出しと、時間の上限で止めた呼び出しは数えない", async () => {
    const t = setup([exhausted()]);
    await t.client.generateJson(request).catch(() => {});
    await t.client.generateJson(request).catch(() => {});
    t.usage.elapsedMs = t.usage.maxTotalMs;
    await t.client.generateJson(request).catch(() => {});
    expect(t.usage.calls).toBe(1);
    expect(t.calls()).toBe(1);
  });

  it("1 つのモデルの上限に達したら、全体に余裕があっても呼ばずに投げる", async () => {
    const usage = new LlmUsage(24, 1_500_000, 2);
    let calls = 0;
    const inner: LlmClient = {
      id: "gemini",
      model: "m1",
      generateJson: async () => {
        calls++;
        return "ok";
      },
    };
    const client = withLimits(inner, { usage });
    await client.generateJson(request);
    await client.generateJson(request);
    await expect(client.generateJson(request)).rejects.toThrow(/1 つのモデル.*\(2\)/);
    expect(calls).toBe(2);
    expect(usage.calls).toBe(2);
  });
});
