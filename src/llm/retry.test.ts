import { describe, expect, it, vi } from "vitest";
import {
  LlmError,
  LlmUsage,
  llmSince,
  withRetry,
  withRoundGap,
  type LlmClient,
  type LlmRequest,
} from "./index.js";

const request = { system: "s", prompt: "p", jsonSchema: {}, schemaName: "x" };
const policy = { retryWaitMs: 15_000, rounds: 2, roundGapMs: 60_000 };

const unavailable = () => new LlmError("Gemini: HTTP 503", { retryable: true, status: 503 });
const badRequest = () => new LlmError("Gemini: HTTP 400", { retryable: false, status: 400 });

/** 時間をモックで進める。`sleep` を呼ぶと、その分だけ `now` が進む。 */
function setup(replies: (string | LlmError)[], maxCalls = 16, maxTotalMs = 1_500_000) {
  const requests: LlmRequest[] = [];
  let clock = 0;
  const sleeps: number[] = [];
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
  const client = withRetry(inner, {
    policy,
    usage,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    log: vi.fn(),
  });
  return { client, usage, sleeps, requests, calls: () => calls };
}

describe("withRetry", () => {
  it("503 のあと、15 秒待って同じモデルで成功する", async () => {
    const t = setup([unavailable(), "ok"]);
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.sleeps).toEqual([15_000]);
    expect(t.usage.calls).toBe(2);
    expect(t.usage.retries).toBe(1);
    expect(t.usage.lastModel).toBe("m1");
  });

  it("タイムアウト・接続の失敗・429 も同じようにやり直す", async () => {
    for (const error of [
      new LlmError("通信に失敗しました", { retryable: true }),
      new LlmError("HTTP 429", { retryable: true, status: 429 }),
    ]) {
      const t = setup([error, "ok"]);
      expect(await t.client.generateJson(request)).toBe("ok");
      expect(t.usage.retries).toBe(1);
    }
  });

  it("やり直しは 1 回だけ。もう一度失敗したら投げる", async () => {
    const t = setup([unavailable(), unavailable(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/1 回やり直しても直りません/);
    expect(t.calls()).toBe(2);
    expect(t.sleeps).toEqual([15_000]);
  });

  it("投げた失敗は、外側から見るとやり直せない失敗", async () => {
    const t = setup([unavailable(), unavailable()]);
    const error: unknown = await t.client.generateJson(request).catch((e: unknown) => e);
    expect((error as LlmError).retryable).toBe(false);
    expect((error as LlmError).status).toBe(503);
  });

  it("400 はやり直さず、すぐ投げる", async () => {
    const t = setup([badRequest(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 400/);
    expect(t.calls()).toBe(1);
    expect(t.sleeps).toEqual([]);
  });

  it("時間の合計の上限を超える待ちは入れず、投げる", async () => {
    const t = setup([unavailable(), "ok"], 16, 10_000);
    await expect(t.client.generateJson(request)).rejects.toThrow(/時間の合計の上限/);
    expect(t.sleeps).toEqual([]);
  });

  it("時間の合計の上限に達したら、呼ばずに投げる", async () => {
    const t = setup(["ok"], 16, 1000);
    t.usage.elapsedMs = 1000;
    await expect(t.client.generateJson(request)).rejects.toThrow(/時間の合計の上限/);
    expect(t.calls()).toBe(0);
  });

  it("呼ぶ回数の上限に達したら、呼ばずに投げる", async () => {
    const t = setup([unavailable(), "ok"], 1);
    await expect(t.client.generateJson(request)).rejects.toThrow(/上限 \(1\)/);
    expect(t.calls()).toBe(1);
  });
});

const schemaRejected = () =>
  new LlmError("Gemini: HTTP 400 too many states", { status: 400, schemaRejected: true });

describe("withRetry: スキーマの 400", () => {
  it("待たずに、同じモデルへ JSON モードで 1 回だけ送り直し、やり直しの回数に数えない", async () => {
    const t = setup([schemaRejected(), "ok"]);
    const before = t.usage.snapshot();
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.requests.map((r) => r.responseMode)).toEqual([undefined, "json"]);
    expect(t.sleeps).toEqual([]);
    expect(t.usage.retries).toBe(0);
    expect(llmSince(t.usage, before)).toEqual({
      model: "m1",
      schemaForm: "json",
      jsonModeFallbacks: 1,
      calls: 2,
      retries: 0,
    });
  });

  it("JSON モードでも 400 なら、それ以上は送り直さない", async () => {
    const t = setup([schemaRejected(), schemaRejected(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 400/);
    expect(t.calls()).toBe(2);
  });

  it("JSON モードの 503 は、今までどおり待ってやり直す", async () => {
    const t = setup([schemaRejected(), unavailable(), "ok"]);
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.sleeps).toEqual([15_000]);
    expect(t.requests.map((r) => r.responseMode)).toEqual([undefined, "json", "json"]);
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
    const t = setup([unavailable(), "ok"]);
    const before = t.usage.snapshot();
    await t.client.generateJson(request);
    expect(llmSince(t.usage, before)).toEqual({
      model: "m1",
      schemaForm: "schema",
      calls: 2,
      retries: 1,
    });
  });

  it("呼んでいなければ undefined、成功がなければ model を省く", async () => {
    const t = setup([badRequest()]);
    const before = t.usage.snapshot();
    expect(llmSince(t.usage, before)).toBeUndefined();
    await t.client.generateJson(request).catch(() => {});
    expect(llmSince(t.usage, before)).toEqual({ calls: 1, retries: 0 });
  });
});

/** 429 の本文から作る、使い切りと 1 分あたりのエラー */
const exhausted = () =>
  new LlmError("Gemini: HTTP 429", { status: 429, quota: "exhausted", retryable: false });
const rate = (retryDelayMs?: number) =>
  new LlmError("Gemini: HTTP 429", {
    status: 429,
    quota: "rate",
    retryable: true,
    ...(retryDelayMs !== undefined ? { retryDelayMs } : {}),
  });

describe("withRetry: 429 の見分け", () => {
  it("1 日の使い切りは、やり直さず投げて、同じモデルを次から呼ばない", async () => {
    const t = setup([exhausted(), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/HTTP 429/);
    expect(t.sleeps).toEqual([]);
    expect(t.calls()).toBe(1);
    expect(t.usage.exhaustedModels.has("m1")).toBe(true);
    // 2 周目 (同じ使用の記録を共有する別のクライアント) でも、API を呼ばず、回数にも数えない
    const error: unknown = await t.client.generateJson(request).catch((e: unknown) => e);
    expect((error as LlmError).quota).toBe("exhausted");
    expect(t.calls()).toBe(1);
    expect(t.usage.calls).toBe(1);
  });

  it("1 分あたりの上限は、retryDelay だけ待ってやり直す", async () => {
    const t = setup([rate(28_000), "ok"]);
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.sleeps).toEqual([28_000]);
    expect(t.usage.retries).toBe(1);
  });

  it("retryDelay がなければ、今までの待ち時間でやり直す", async () => {
    const t = setup([rate(), "ok"]);
    expect(await t.client.generateJson(request)).toBe("ok");
    expect(t.sleeps).toEqual([15_000]);
  });

  it("retryDelay が長すぎるときは待たずに投げる", async () => {
    const t = setup([rate(300_000), "ok"]);
    await expect(t.client.generateJson(request)).rejects.toThrow(/上限を超える/);
    expect(t.sleeps).toEqual([]);
  });

  it("2 周目の最初のモデルが使い切りなら、周の間を待たない", async () => {
    const sleeps: number[] = [];
    const usage = new LlmUsage(16);
    const inner: LlmClient = {
      id: "gemini",
      model: "m1",
      generateJson: async () => {
        throw exhausted();
      },
    };
    const options = { policy, usage, sleep: async (ms: number) => void sleeps.push(ms) };
    await withRetry(inner, options)
      .generateJson(request)
      .catch(() => {});
    await withRoundGap(withRetry(inner, options), options)
      .generateJson(request)
      .catch(() => {});
    expect(sleeps).toEqual([]);
    expect(usage.calls).toBe(1);
  });

  it("飛ばしたモデルは llmSince の quotaExhausted に残る", async () => {
    const t = setup([exhausted()]);
    const before = t.usage.snapshot();
    await t.client.generateJson(request).catch(() => {});
    await t.client.generateJson(request).catch(() => {});
    expect(llmSince(t.usage, before)).toEqual({ quotaExhausted: ["m1"], calls: 1, retries: 0 });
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

  it("やり直しと JSON モードへの送り直しは、1 回ずつ数える", async () => {
    const t = setup([schemaRejected(), unavailable(), "ok"]);
    await t.client.generateJson(request);
    expect(t.usage.calls).toBe(3);
    expect(t.calls()).toBe(3);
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
    const client = withRetry(inner, { policy, usage, sleep: async () => {} });
    await client.generateJson(request);
    await client.generateJson(request);
    await expect(client.generateJson(request)).rejects.toThrow(/1 つのモデル.*\(2\)/);
    expect(calls).toBe(2);
    expect(usage.calls).toBe(2);
  });
});
