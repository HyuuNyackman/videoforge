import { describe, expect, it } from "vitest";
import { fixtureScript } from "./fixture.js";
import { generateScript, QuotaExhaustedError, ScriptGenerationError } from "./generate.js";
import {
  LlmError,
  LlmUsage,
  llmClientsFromEnv,
  withLimits,
  type LlmRequest,
} from "../llm/index.js";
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
  const client = withLimits(inner, { usage });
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

  it("JSON モードの出力が Zod に落ちたら、同じモデルでは作り直さず、次のモデルへ回る", async () => {
    const t = wrapped([rejected(), invalid]);
    const next = mockClient("next", [good]);
    const result = await generateScript({
      clients: [t.client, next],
      topic,
      dictionary: emptyDictionary,
    });
    expect(result.client).toBe("next");
    expect(result.attempts).toBe(2);
    expect(t.seen.map((r) => r.responseMode)).toEqual([undefined, "json"]);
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

  it("検証に落ちたら、同じモデルでは作り直さず、次のモデルへ回る", async () => {
    const gemini = mockClient("gemini", [invalid, good]);
    const groq = mockClient("groq", [good]);
    const result = await generateScript({
      clients: [gemini, groq],
      topic,
      dictionary: emptyDictionary,
    });
    expect(gemini.calls).toBe(1);
    expect(result.client).toBe("groq");
    expect(result.attempts).toBe(2);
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

  it("写しの検査に落ちた台本は次のモデルへ回り、問題がそのプロンプトに入る", async () => {
    const copiedText = "これは写しの文です。".repeat(4);
    const copied = fixtureScript(topic.key);
    copied.sections[1]!.lines[0]!.text = copiedText;
    const prompts: string[] = [];
    const gemini = mockClient("gemini", [JSON.stringify(copied)]);
    const next = mockClient("next", [good]);
    for (const client of [gemini, next]) {
      const original = client.generateJson.bind(client);
      client.generateJson = async (request) => {
        prompts.push(request.prompt);
        return original(request);
      };
    }
    await generateScript({
      clients: [gemini, next],
      topic: { ...topic, excerpt: copiedText },
      dictionary: emptyDictionary,
    });
    expect(gemini.calls).toBe(1);
    expect(next.calls).toBe(1);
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

  it("侮辱の語がある台本は次のモデルへ回り、問題がそのプロンプトに入る", async () => {
    const insulting = fixtureScript(topic.key);
    insulting.sections[1]!.lines[0]!.text = "作者は無能なので、これは使うべきではありません。";
    const prompts: string[] = [];
    const gemini = mockClient("gemini", [JSON.stringify(insulting)]);
    const next = mockClient("next", [good]);
    for (const client of [gemini, next]) {
      const original = client.generateJson.bind(client);
      client.generateJson = async (request) => {
        prompts.push(request.prompt);
        return original(request);
      };
    }
    const result = await generateScript({
      clients: [gemini, next],
      topic,
      dictionary: emptyDictionary,
      policy: { insultTerms: ["無能"] },
    });
    expect(gemini.calls).toBe(1);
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
    const a = mockClient("gemini", [invalid]);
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

  describe("モデルの切り替え (fetch のモック)", () => {
    const geminiBody = (text: string) => ({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
    });
    const claudeBody = (text: string) => ({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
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
    /** Claude の呼び出し。`status` が 200 なら成功 */
    const fakeClaude = (status: number) => {
      const called: string[] = [];
      const claudeFetch = async () => {
        called.push("claude-haiku-5-5");
        return new Response(
          JSON.stringify(
            status === 200
              ? claudeBody(good)
              : { type: "error", error: { type: "api_error", message: "x" } },
          ),
          { status, headers: { "content-type": "application/json" } },
        );
      };
      return { claudeFetch, called };
    };
    const env = { GEMINI_API_KEY: "k", ANTHROPIC_API_KEY: "a" };

    it("本文が読めない 429 は使い切りとして、次のモデルへ回る", async () => {
      const fetch = async (url: string) => {
        const model = /models\/([^:]+):/.exec(url)?.[1] ?? "";
        called.push(model);
        return model === "gemini-3.8-flash"
          ? new Response(JSON.stringify(geminiBody(good)), { status: 200 })
          : new Response("{}", { status: 429 });
      };
      const called: string[] = [];
      const clients = llmClientsFromEnv(env, { fetch });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("1 つ目のモデルが 1 分あたりの 429 でも、待たずに 1 回だけ呼んで 2 つ目のモデルで成功する", async () => {
      const { fetch, called } = fakeFetch({ "gemini-4-hydrogen": 429, "gemini-3.8-flash": 200 });
      const clients = llmClientsFromEnv(env, { fetch });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.client).toBe("gemini");
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("Gemini の 2 つが 503 なら、順に 1 回ずつ呼んで、最後の Claude で成功する", async () => {
      const { fetch, called } = fakeFetch({ "gemini-4-hydrogen": 503, "gemini-3.8-flash": 503 });
      const claude = fakeClaude(200);
      const clients = llmClientsFromEnv(env, { fetch, claudeFetch: claude.claudeFetch });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(claude.called).toEqual(["claude-haiku-5-5"]);
      expect(result.client).toBe("claude");
      expect(result.model).toBe("claude-haiku-5-5");
    });

    it("Gemini の出力が検査に落ちたら、次のモデルへ進み、順どおり 1 回ずつ呼ぶ", async () => {
      const called: string[] = [];
      const fetch = async (url: string) => {
        const model = /models\/([^:]+):/.exec(url)?.[1] ?? "";
        called.push(model);
        return new Response(
          JSON.stringify(geminiBody(model === "gemini-3.8-flash" ? good : invalid)),
          { status: 200 },
        );
      };
      const clients = llmClientsFromEnv(env, { fetch });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("3 つとも失敗したら、モデル名と理由を並べて止まり、各モデルを 1 回しか呼ばない", async () => {
      const { fetch, called } = fakeFetch({});
      const claude = fakeClaude(529);
      const clients = llmClientsFromEnv(env, { fetch, claudeFetch: claude.claudeFetch });
      const error: unknown = await generateScript({
        clients,
        topic,
        dictionary: emptyDictionary,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScriptGenerationError);
      const message = (error as Error).message;
      for (const model of ["gemini-4-hydrogen", "gemini-3.8-flash", "claude-haiku-5-5"]) {
        expect(message).toContain(model);
      }
      expect(message).toContain("3 個のモデルがすべて失敗");
      expect(message).not.toContain("GROQ");
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(claude.called).toHaveLength(1);
    });

    it("ANTHROPIC_API_KEY がなければ、Claude を呼ばずに Gemini の 2 つだけで止まる", async () => {
      const { fetch, called } = fakeFetch({});
      const clients = llmClientsFromEnv({ GEMINI_API_KEY: "k" }, { fetch });
      const error: unknown = await generateScript({
        clients,
        topic,
        dictionary: emptyDictionary,
      }).catch((e: unknown) => e);
      expect((error as Error).message).toContain("2 個のモデルがすべて失敗");
      expect(called).toHaveLength(2);
    });

    it("400 は次のモデルへ回る", async () => {
      const { fetch, called } = fakeFetch({ "gemini-4-hydrogen": 400, "gemini-3.8-flash": 200 });
      const clients = llmClientsFromEnv(env, { fetch });
      const result = await generateScript({ clients, topic, dictionary: emptyDictionary });
      expect(called).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
      expect(result.model).toBe("gemini-3.8-flash");
    });

    it("LLM に使う時間の合計の上限を超えたら、以降は呼ばずに止まる", async () => {
      let clock = 0;
      const calls: string[] = [];
      const fetch = async (url: string) => {
        calls.push(/models\/([^:]+):/.exec(url)?.[1] ?? "");
        clock += 60_000; // 1 回の呼び出しに 60 秒かかる
        return new Response("{}", { status: 503 });
      };
      const claude = fakeClaude(200);
      const clients = llmClientsFromEnv(env, {
        fetch,
        claudeFetch: claude.claudeFetch,
        now: () => clock,
        settings: { maxTotalMs: 100_000 },
      });
      const error: unknown = await generateScript({
        clients,
        topic,
        dictionary: emptyDictionary,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScriptGenerationError);
      // 2 つのモデル (60 秒 + 60 秒) で上限を超え、Claude は呼ばない
      expect(calls).toHaveLength(2);
      expect(claude.called).toEqual([]);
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

  it("使い切りのモデルは、次の段階でも呼ばない (実際のクライアントの包み方で)", async () => {
    let aCalls = 0;
    const usage = new LlmUsage(24);
    const wrap = (model: string, reply: () => Promise<string>) =>
      withLimits(
        {
          id: "gemini",
          model,
          generateJson: async () => {
            if (model === "a") aCalls++;
            return reply();
          },
        },
        { usage },
      );
    const a = wrap("a", async () => {
      throw exhaustedError();
    });
    const b = wrap("b", async () => invalid);
    for (let stage = 0; stage < 2; stage++) {
      await generateScript({ clients: [a, b], topic, dictionary: emptyDictionary }).catch(() => {});
    }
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

  it("既定では 1 分以内 (約 50 秒)・約 250 字がプロンプトに入る", async () => {
    const prompt = await promptFor();
    expect(prompt).toContain("約 50 秒");
    expect(prompt).toContain("約 250 字");
  });

  it("設定の目標と話す速さから字数を出す", async () => {
    const prompt = await promptFor({ targetMs: 20_000, charsPerSecond: 6 });
    expect(prompt).toContain("約 20 秒");
    expect(prompt).toContain("約 120 字");
  });

  it("つかみは冒頭の 2〜3 秒で題材が分かる一言にする", async () => {
    expect(await promptFor()).toContain("冒頭の 2〜3 秒");
  });

  it("冒頭の 1 文は結論・事実・数字で始め、前置きで始めない", async () => {
    const prompt = await promptFor();
    expect(prompt).toContain("結論・意外な事実・数字");
    expect(prompt).toContain("前置きで始めない");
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
