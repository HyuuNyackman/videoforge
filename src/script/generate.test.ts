import { describe, expect, it } from "vitest";
import { fixtureScript } from "./fixture.js";
import { generateScript, QuotaExhaustedError, ScriptGenerationError } from "./generate.js";
import { LlmError, LlmUsage, llmClientsFromEnv, withRetry, type LlmRequest } from "../llm/index.js";
import { emptyDictionary, mockClient, topic } from "./testing.js";

const good = JSON.stringify(fixtureScript(topic.key));
const invalid = JSON.stringify({ schemaVersion: 1 });

const rejected = () =>
  new LlmError("Gemini: HTTP 400 too many states", { status: 400, schemaRejected: true });

function wrapped(replies: (string | Error)[]) {
  const seen: LlmRequest[] = [];
  const inner = mockClient("gemini", replies);
  const original = inner.generateJson.bind(inner);
  inner.generateJson = async (request) => {
    seen.push(request);
    return original(request);
  };
  const usage = new LlmUsage(16);
  const client = withRetry(inner, {
    policy: { retryWaitMs: 0, rounds: 1, roundGapMs: 0 },
    usage,
    sleep: async () => {},
  });
  return { client, seen, usage };
}

describe("generateScript: スキーマの 400 と JSON モード", () => {
  it("スキーマの 400 のあと、JSON モードで成功する", async () => {
    const t = wrapped([rejected(), good]);
    const result = await generateScript({
      clients: [t.client],
      topic,
      dictionary: emptyDictionary,
    });
    expect(result.client).toBe("gemini");
    expect(t.seen.map((r) => r.responseMode)).toEqual([undefined, "json"]);
    expect(t.usage.lastForm).toBe("json");
  });

  it("JSON モードの出力が Zod に落ちたら、作り直す (最初から JSON モードで送る)", async () => {
    const t = wrapped([rejected(), invalid, good]);
    const result = await generateScript({
      clients: [t.client],
      topic,
      dictionary: emptyDictionary,
    });
    expect(result.attempts).toBe(2);
    expect(t.seen.map((r) => r.responseMode)).toEqual([undefined, "json", "json"]);
    expect(t.seen[2]!.prompt).toContain("前回の出力の問題");
  });
});

describe("generateScript", () => {
  it("検証に通れば 1 回で返し、読みの案も整える", async () => {
    const gemini = mockClient("gemini", [good]);
    const result = await generateScript({ clients: [gemini], topic, dictionary: emptyDictionary });
    expect(result.client).toBe("gemini");
    expect(result.attempts).toBe(1);
    expect(result.script.shorts.sectionIds).toEqual(["s3", "s4"]);
    expect(result.report.proposals).toEqual([{ surface: "Zod", reading: "ゾッド" }]);
  });

  it("検証に落ちたら 1 回だけ作り直す", async () => {
    const gemini = mockClient("gemini", [invalid, good]);
    const groq = mockClient("groq", [good]);
    const result = await generateScript({
      clients: [gemini, groq],
      topic,
      dictionary: emptyDictionary,
    });
    expect(result.client).toBe("gemini");
    expect(gemini.calls).toBe(2);
    expect(groq.calls).toBe(0);
  });

  it("1 つ目が作り直しても落ちたら、2 つ目のモデルへ回る", async () => {
    const gemini = mockClient("gemini", [invalid, "not json", good]);
    const groq = mockClient("groq", [good]);
    const result = await generateScript({
      clients: [gemini, groq],
      topic,
      dictionary: emptyDictionary,
    });
    expect(gemini.calls).toBe(2);
    expect(result.client).toBe("groq");
    expect(result.attempts).toBe(3);
  });

  it("通信の失敗は作り直さず、すぐ次へ回る", async () => {
    const gemini = mockClient("gemini", [new LlmError("HTTP 503")]);
    const groq = mockClient("groq", [good]);
    const result = await generateScript({
      clients: [gemini, groq],
      topic,
      dictionary: emptyDictionary,
    });
    expect(gemini.calls).toBe(1);
    expect(result.client).toBe("groq");
  });

  it("写しの検査に落ちた台本は作り直しになり、問題がプロンプトに入る", async () => {
    const copiedText = "これは写しの文です。".repeat(4);
    const copied = fixtureScript(topic.key);
    copied.sections[1]!.lines[0]!.text = copiedText;
    const prompts: string[] = [];
    const gemini = mockClient("gemini", [JSON.stringify(copied), good]);
    const original = gemini.generateJson.bind(gemini);
    gemini.generateJson = async (request) => {
      prompts.push(request.prompt);
      return original(request);
    };
    await generateScript({
      clients: [gemini],
      topic: { ...topic, excerpt: copiedText },
      dictionary: emptyDictionary,
    });
    expect(gemini.calls).toBe(2);
    expect(prompts[0]).not.toContain("前回の出力の問題");
    expect(prompts[1]).toContain("30 字以上同じ文字列");
  });

  it("1 文の長さの目安をプロンプトに入れる (指定しなければ既定の 40 字)", async () => {
    const prompts: string[] = [];
    const run = async (sentenceChars?: number) => {
      const gemini = mockClient("gemini", [good]);
      const original = gemini.generateJson.bind(gemini);
      gemini.generateJson = async (request) => {
        prompts.push(request.prompt);
        return original(request);
      };
      await generateScript({
        clients: [gemini],
        topic,
        dictionary: emptyDictionary,
        ...(sentenceChars === undefined ? {} : { sentenceChars }),
      });
    };
    await run();
    await run(30);
    expect(prompts[0]).toContain("1 文は 40 字ほどまでにする。長くなるときは、文を 2 つに割る");
    expect(prompts[1]).toContain("1 文は 30 字ほどまでにする");
  });

  it("侮辱の語がある台本は作り直しになり、問題がプロンプトに入る", async () => {
    const insulting = fixtureScript(topic.key);
    insulting.sections[1]!.lines[0]!.text = "作者は無能なので、これは使うべきではありません。";
    const prompts: string[] = [];
    const gemini = mockClient("gemini", [JSON.stringify(insulting), good]);
    const original = gemini.generateJson.bind(gemini);
    gemini.generateJson = async (request) => {
      prompts.push(request.prompt);
      return original(request);
    };
    const result = await generateScript({
      clients: [gemini],
      topic,
      dictionary: emptyDictionary,
      policy: { insultTerms: ["無能"] },
    });
    expect(gemini.calls).toBe(2);
    expect(result.attempts).toBe(2);
    expect(prompts[1]).toContain("無能");
  });

  it("プロンプトに、貶めない・断定的に否定しない・噂を書かない・思想に賛否を書かない指示が入る", async () => {
    const prompts: string[] = [];
    const gemini = mockClient("gemini", [good]);
    const original = gemini.generateJson.bind(gemini);
    gemini.generateJson = async (request) => {
      prompts.push(request.prompt);
      return original(request);
    };
    await generateScript({ clients: [gemini], topic, dictionary: emptyDictionary });
    for (const phrase of ["貶めない", "断定的に否定しない", "噂", "賛成・反対"]) {
      expect(prompts[0]).toContain(phrase);
    }
  });

  it("全部のクライアントが落ちたら ScriptGenerationError", async () => {
    const a = mockClient("gemini", [invalid, invalid]);
    const b = mockClient("groq", [new LlmError("HTTP 500")]);
    await expect(
      generateScript({ clients: [a, b], topic, dictionary: emptyDictionary }),
    ).rejects.toThrow(ScriptGenerationError);
  });

  it("プロンプトに辞書の語を渡す", async () => {
    const prompts: string[] = [];
    const client = mockClient("gemini", [good]);
    const original = client.generateJson.bind(client);
    client.generateJson = async (request) => {
      prompts.push(request.prompt);
      return original(request);
    };
    await generateScript({
      clients: [client],
      topic,
      dictionary: {
        version: 1,
        entries: [
          {
            surface: "pnpm",
            reading: "ピーエヌピーエム",
            accentType: 0,
            wordType: "PROPER_NOUN",
            priority: 5,
            mode: "dict",
          },
        ],
      },
    });
    expect(prompts[0]).toContain("pnpm");
    expect(prompts[0]).not.toContain("ピーエヌピーエム");
  });

  describe("Gemini のモデルの切り替え (fetch のモック)", () => {
    const geminiBody = (text: string) => ({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
    });
    /** 1 分あたりの上限の 429 の本文 */
    const perMinute = JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }],
          },
        ],
      },
    });
    /** URL のモデル名ごとに、決まった状態の応答を返す */
    const fakeFetch = (statusByModel: Record<string, number>) => {
      const called: string[] = [];
      const fetch = async (url: string) => {
        const model = /models\/([^:]+):/.exec(url)?.[1] ?? "";
        called.push(model);
        const status = statusByModel[model] ?? 500;
        return status === 200
          ? new Response(JSON.stringify(geminiBody(good)), { status })
          : new Response(status === 429 ? perMinute : "{}", { status });
      };
      return { fetch, called };
    };

    it("本文が読めない 429 は使い切りとして、やり直さず次のモデルへ回る", async () => {
      const fetch = async (url: string) => {
        const model = /models\/([^:]+):/.exec(url)?.[1] ?? "";
        called.push(model);
        return model === "gemini-3.8-flash"
          ? new Response(JSON.stringify(geminiBody(good)), { status: 200 })
          : new Response("{}", { status: 429 });
      };
      const called: string[] = [];
      const clients = llmClientsFromEnv({ GEMINI_API_KEY: "k" }, { fetch, sleep: async () => {} });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("1 つ目のモデルが 1 分あたりの 429 のままなら、やり直してから 2 つ目のモデルで成功する", async () => {
      const { fetch, called } = fakeFetch({ "gemini-4-hydrogen": 429, "gemini-3.8-flash": 200 });
      const clients = llmClientsFromEnv({ GEMINI_API_KEY: "k" }, { fetch, sleep: async () => {} });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual([...Array(2).fill("gemini-4-hydrogen"), "gemini-3.8-flash"]);
      expect(result.client).toBe("gemini");
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("5xx はやり直してから次のモデルへ回る (4 つ目のモデルまで)", async () => {
      const { fetch, called } = fakeFetch({ "gemini-3.5-flash-lite": 200 });
      const geminiModels = [
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
      ];
      const clients = llmClientsFromEnv(
        { GEMINI_API_KEY: "k" },
        { fetch, sleep: async () => {}, settings: { geminiModels } },
      );
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      // 5xx はそれぞれ 1 回 + 1 回やり直してから次へ回る
      expect(called).toEqual([
        ...Array(2).fill("gemini-4-hydrogen"),
        ...Array(2).fill("gemini-3.8-flash"),
        ...Array(2).fill("gemini-3.6-flash"),
        "gemini-3.5-flash-lite",
      ]);
      expect(result.model).toBe("gemini-3.5-flash-lite");
    });

    it("4 つともやり直しても失敗したら、モデル名と理由を並べて止まる", async () => {
      const { fetch, called } = fakeFetch({});
      const clients = llmClientsFromEnv({ GEMINI_API_KEY: "k" }, { fetch, sleep: async () => {} });
      const error: unknown = await generateScript({
        clients,
        topic,
        dictionary: emptyDictionary,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScriptGenerationError);
      const message = (error as Error).message;
      for (const model of [
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
      ]) {
        expect(message).toContain(model);
      }
      expect(message).toContain("4 個のモデルがすべて失敗");
      expect(message).not.toContain("GROQ");
      // 500 はやり直す。1 周で 1 モデル 2 回ずつ、2 周で 16 回。実行の上限 (16 回) に収まる
      expect(called).toHaveLength(16);
    });

    it("400 はやり直さず次のモデルへ回る", async () => {
      const { fetch, called } = fakeFetch({ "gemini-4-hydrogen": 400, "gemini-3.8-flash": 200 });
      const clients = llmClientsFromEnv({ GEMINI_API_KEY: "k" }, { fetch, sleep: async () => {} });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("503 は待って同じモデルで成功する", async () => {
      const calls: string[] = [];
      const sleeps: number[] = [];
      const fetch = async (url: string) => {
        calls.push(/models\/([^:]+):/.exec(url)?.[1] ?? "");
        return calls.length < 2
          ? new Response("{}", { status: 503 })
          : new Response(JSON.stringify(geminiBody(good)), { status: 200 });
      };
      const clients = llmClientsFromEnv(
        { GEMINI_API_KEY: "k" },
        { fetch, sleep: async (ms) => void sleeps.push(ms) },
      );
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(calls).toEqual(Array(2).fill("gemini-4-hydrogen"));
      expect(sleeps).toEqual([15_000]);
      expect(result.model).toBe("gemini-4-hydrogen");
    });

    it("4 つすべて 503 でも、一周目が終わってから 60 秒待ってもう一周すると成功する", async () => {
      const calls: string[] = [];
      const sleeps: number[] = [];
      const fetch = async (url: string) => {
        calls.push(/models\/([^:]+):/.exec(url)?.[1] ?? "");
        // 一周目 (4 モデル × 2 回 = 8 回) は 503、二周目の最初の呼び出しで成功
        return calls.length <= 8
          ? new Response("{}", { status: 503 })
          : new Response(JSON.stringify(geminiBody(good)), { status: 200 });
      };
      const clients = llmClientsFromEnv(
        { GEMINI_API_KEY: "k" },
        { fetch, sleep: async (ms) => void sleeps.push(ms) },
      );
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(calls).toHaveLength(9);
      expect(calls.slice(0, 8)).toEqual(
        [
          "gemini-4-hydrogen",
          "gemini-3.8-flash",
          "gemini-3.6-flash",
          "gemini-3.5-flash-lite",
        ].flatMap((m) => [m, m]),
      );
      expect(sleeps).toEqual([15_000, 15_000, 15_000, 15_000, 60_000]);
      expect(result.model).toBe("gemini-4-hydrogen");
    });

    it("LLM に使う時間の合計の上限を超えたら、以降は呼ばずに止まる", async () => {
      let clock = 0;
      const calls: string[] = [];
      const fetch = async (url: string) => {
        calls.push(/models\/([^:]+):/.exec(url)?.[1] ?? "");
        clock += 60_000; // 1 回の呼び出しに 60 秒かかる
        return new Response("{}", { status: 503 });
      };
      const clients = llmClientsFromEnv(
        { GEMINI_API_KEY: "k" },
        {
          fetch,
          now: () => clock,
          sleep: async (ms) => void (clock += ms),
          settings: { maxTotalMs: 100_000 },
        },
      );
      const error: unknown = await generateScript({
        clients,
        topic,
        dictionary: emptyDictionary,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScriptGenerationError);
      // 1 つ目のモデルの 2 回 (60 秒 + 待ち 15 秒 + 60 秒) で上限を超え、残りは呼ばない
      expect(calls).toHaveLength(2);
      expect((error as Error).message).toContain("時間の合計の上限");
    });
  });
});

describe("generateScript: 知らない画面の部品", () => {
  it("bullets に置き換えて通し、警告を出す (検証で落とさない)", async () => {
    const script = structuredClone(fixtureScript(topic.key)) as unknown as {
      sections: { visual: unknown }[];
    };
    script.sections[0]!.visual = { component: "timeline" };
    const logs: string[] = [];
    const result = await generateScript({
      clients: [mockClient("gemini", [JSON.stringify(script)])],
      topic,
      dictionary: emptyDictionary,
      log: (message) => logs.push(message),
    });
    expect(result.attempts).toBe(1);
    expect(result.script.sections[0]!.visual.component).toBe("bullets");
    expect(result.warnings).toHaveLength(1);
    expect(logs.some((line) => line.includes("警告") && line.includes("timeline"))).toBe(true);
  });

  it("JSON モードのプロンプトに、使える値の一覧を入れる", async () => {
    const seen: LlmRequest[] = [];
    const client = mockClient("gemini", [good]);
    const original = client.generateJson.bind(client);
    client.generateJson = async (request) => {
      seen.push(request);
      return original(request);
    };
    await generateScript({ clients: [client], topic, dictionary: emptyDictionary });
    expect(seen[0]!.jsonModeNotes?.join("")).toContain("title、repoCard、articleCard、bullets");
  });
});

describe("generateScript: 無料枠の使い切り", () => {
  const exhaustedError = () =>
    new LlmError("Gemini: HTTP 429", { status: 429, quota: "exhausted" });

  it("全モデルが使い切りなら、使い切りと分かるエラーにする", async () => {
    const a = mockClient("a", [exhaustedError()]);
    const b = mockClient("b", [exhaustedError()]);
    const error: unknown = await generateScript({
      clients: [a, b],
      topic,
      dictionary: emptyDictionary,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QuotaExhaustedError);
    expect((error as QuotaExhaustedError).errorKind).toBe("gemini_quota_exhausted");
    expect((error as Error).message).toContain(
      "Gemini の無料枠を使い切った。太平洋時間の 0 時 (日本時間の 17 時",
    );
    expect((error as Error).message).toContain("以降に再実行する");
  });

  it("一部だけなら、ほかのモデルで作る。全部でなく、ほかの理由の失敗が混じるなら通常のエラー", async () => {
    const ok = await generateScript({
      clients: [mockClient("a", [exhaustedError()]), mockClient("b", [good])],
      topic,
      dictionary: emptyDictionary,
    });
    expect(ok.client).toBe("b");
    const error: unknown = await generateScript({
      clients: [
        mockClient("a", [exhaustedError()]),
        mockClient("b", [new LlmError("Gemini: HTTP 400")]),
      ],
      topic,
      dictionary: emptyDictionary,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScriptGenerationError);
    expect(error).not.toBeInstanceOf(QuotaExhaustedError);
  });

  it("使い切りのモデルは 2 周目でも呼ばない (実際のクライアントの包み方で)", async () => {
    let aCalls = 0;
    const usage = new LlmUsage(24);
    const wrap = (model: string, reply: () => Promise<string>) =>
      withRetry(
        {
          id: "gemini",
          model,
          generateJson: async () => {
            if (model === "a") aCalls++;
            return reply();
          },
        },
        { policy: { retryWaitMs: 0, rounds: 2, roundGapMs: 0 }, usage, sleep: async () => {} },
      );
    const a = wrap("a", async () => {
      throw exhaustedError();
    });
    const b = wrap("b", async () => invalid);
    const error: unknown = await generateScript({
      clients: [a, b, a, b],
      topic,
      dictionary: emptyDictionary,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScriptGenerationError);
    expect(aCalls).toBe(1);
    expect(usage.exhaustedModels.has("a")).toBe(true);
  });
});

describe("generateScript: Shorts の字数の目安", () => {
  async function promptFor(shorts?: { targetMs: number; charsPerSecond: number }) {
    const prompts: string[] = [];
    const client = mockClient("gemini", [good]);
    const original = client.generateJson.bind(client);
    client.generateJson = async (request) => {
      prompts.push(request.prompt);
      return original(request);
    };
    await generateScript({
      clients: [client],
      topic,
      dictionary: emptyDictionary,
      ...(shorts ? { shorts } : {}),
    });
    return prompts[0]!;
  }

  it("既定では約 30 秒・約 150 字がプロンプトに入る", async () => {
    const prompt = await promptFor();
    expect(prompt).toContain("約 30 秒");
    expect(prompt).toContain("約 150 字");
  });

  it("設定の目標と話す速さから字数を出す", async () => {
    const prompt = await promptFor({ targetMs: 20_000, charsPerSecond: 6 });
    expect(prompt).toContain("約 20 秒");
    expect(prompt).toContain("約 120 字");
  });

  it("つかみは冒頭の 2〜3 秒で題材が分かる一言にする", async () => {
    expect(await promptFor()).toContain("冒頭の 2〜3 秒");
  });
});

describe("generateScript: 画面の部品の誤りは台本全体を落とさない", () => {
  const broken = () => {
    const script = structuredClone(fixtureScript(topic.key)) as unknown as {
      sections: { visual: unknown }[];
    };
    script.sections[1]!.visual = { component: "compare", left: "A", right: "B" };
    return JSON.stringify(script);
  };

  it("1 回目で通り、置き換えを警告に残す (JSON モードも同じ検証を通る)", async () => {
    const result = await generateScript({
      clients: [mockClient("gemini", [broken()])],
      topic,
      dictionary: emptyDictionary,
    });
    expect(result.script.sections[1]!.visual.component).toBe("bullets");
    expect(result.warnings.some((w) => w.includes("sections.1.visual"))).toBe(true);
    expect(result.attempts).toBe(1);

    const t = wrapped([rejected(), broken()]);
    const viaJson = await generateScript({
      clients: [t.client],
      topic,
      dictionary: emptyDictionary,
    });
    expect(t.usage.lastForm).toBe("json");
    expect(viaJson.script.sections[1]!.visual.component).toBe("bullets");
  });

  it("本体 (語りの欠け) の誤りは、今までどおり失敗にする", async () => {
    const script = JSON.parse(broken()) as { sections: { lines: unknown }[] };
    script.sections[0]!.lines = [];
    await expect(
      generateScript({
        clients: [mockClient("gemini", [JSON.stringify(script), JSON.stringify(script)])],
        topic,
        dictionary: emptyDictionary,
      }),
    ).rejects.toThrow(ScriptGenerationError);
  });
});
