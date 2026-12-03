import { describe, expect, it, vi } from "vitest";
import {
  MAX_ENUM_VALUES,
  createGeminiClient,
  llmClientsFromEnv,
  llmStageClientsFromEnv,
  toLlmJsonSchema,
  LlmError,
} from "./index.js";
import { scriptJsonSchema } from "../core/script-schema.js";

const request = {
  system: "sys",
  prompt: "p",
  jsonSchema: { type: "object" },
  schemaName: "script",
};

function reply(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("createGeminiClient", () => {
  it("キーはヘッダーで送り、スキーマを responseFormat に入れる", async () => {
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"a":1}' }] } }],
    });
    const client = createGeminiClient({ apiKey: "k", fetch });
    expect(await client.generateJson(request)).toBe('{"a":1}');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/models/${client.model}:generateContent`);
    expect(url).not.toContain("k=");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.responseFormat.text.mimeType).toBe("APPLICATION_JSON");
    expect(body.generationConfig.responseFormat.text.schema).toEqual({ type: "object" });
  });

  it("途中で切れた出力と HTTP のエラーは LlmError", async () => {
    const cut = reply({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }] });
    await expect(
      createGeminiClient({ apiKey: "k", fetch: cut }).generateJson(request),
    ).rejects.toThrow(LlmError);
    const bad = reply({ error: "x" }, 429);
    await expect(
      createGeminiClient({ apiKey: "k", fetch: bad }).generateJson(request),
    ).rejects.toThrow(/HTTP 429/);
  });

  it("通信の失敗のメッセージにキーを含めない", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("boom secret-key");
    });
    const error: unknown = await createGeminiClient({ apiKey: "secret-key", fetch })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as Error).message).not.toContain("secret-key");
  });
});

describe("toLlmJsonSchema", () => {
  it("$schema を外し、oneOf を anyOf にする", () => {
    const out = JSON.stringify(toLlmJsonSchema(scriptJsonSchema()));
    expect(out).not.toContain("oneOf");
    expect(out).not.toContain("$schema");
    expect(out).toContain("anyOf");
  });

  it("台本のスキーマの木に、長さ・個数・パターン・説明・長い enum がない", () => {
    const banned = [
      "minLength",
      "maxLength",
      "pattern",
      "minItems",
      "maxItems",
      "description",
      "prefixItems",
      "additionalProperties",
      "format",
    ];
    const found: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (Array.isArray(node)) return node.forEach((child, i) => walk(child, `${path}[${i}]`));
      if (node === null || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if (key === "properties") {
          for (const [name, value] of Object.entries(child as object)) {
            walk(value, `${path}.${name}`);
          }
          continue;
        }
        if (banned.includes(key)) found.push(`${path}.${key}`);
        if (key === "enum" && (child as unknown[]).length > MAX_ENUM_VALUES)
          found.push(`${path}.enum`);
        walk(child, `${path}.${key}`);
      }
    };
    walk(toLlmJsonSchema(scriptJsonSchema()), "$");
    expect(found).toEqual([]);
  });

  it("型・必須の項目・短い enum・const は残し、項目の名前は外さない", () => {
    const out = toLlmJsonSchema({
      type: "object",
      properties: {
        pattern: { type: "string", maxLength: 3, description: "長い説明" },
        role: { type: "string", enum: ["a", "b"] },
        key: { type: "string", enum: Array.from({ length: 20 }, (_, i) => `k${i}`) },
        rows: {
          type: "array",
          minItems: 1,
          prefixItems: [{ type: "string" }, { type: "string" }],
        },
      },
      required: ["pattern"],
      additionalProperties: false,
    });
    expect(out).toEqual({
      type: "object",
      properties: {
        pattern: { type: "string" },
        role: { type: "string", enum: ["a", "b"] },
        key: { type: "string" },
        rows: { type: "array", items: { type: "string" } },
      },
      required: ["pattern"],
    });
  });
});

describe("Gemini のスキーマの 400 と JSON モード", () => {
  const tooManyStates = {
    error: {
      code: 400,
      message:
        "The specified schema produces a constraint that has too many states for serving. Typical causes of this error are schemas with lots of text",
    },
  };

  it("スキーマが原因の 400 は schemaRejected になり、ほかの 400 はならない", async () => {
    const rejected: unknown = await createGeminiClient({
      apiKey: "k",
      fetch: reply(tooManyStates, 400),
    })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(rejected).toBeInstanceOf(LlmError);
    expect((rejected as LlmError).schemaRejected).toBe(true);
    const other: unknown = await createGeminiClient({
      apiKey: "k",
      fetch: reply({ error: { message: "API key not valid" } }, 400),
    })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect((other as LlmError).schemaRejected).toBe(false);
  });

  it("JSON モードは、スキーマを渡さず、形の説明をプロンプトに足す", async () => {
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
    });
    const jsonSchema = { type: "object", properties: { a: { type: "string" } } };
    await createGeminiClient({ apiKey: "k", fetch }).generateJson({
      ...request,
      jsonSchema,
      responseMode: "json",
    });
    const body = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseFormat).toBeUndefined();
    const prompt = body.contents[0].parts[0].text as string;
    expect(prompt).toContain("p\n");
    expect(prompt).toContain(JSON.stringify(jsonSchema));
  });
});

describe("llmClientsFromEnv", () => {
  const ids = (clients: { id: string; model: string }[]) =>
    clients.map((client) => `${client.id}:${client.model}`);

  it("既定は Gemini 4 Hydrogen → Gemini 3.8 Flash → Claude Haiku 5.5 の 3 つを 1 周だけで、Groq はない", () => {
    const clients = llmClientsFromEnv({
      GEMINI_API_KEY: "g",
      ANTHROPIC_API_KEY: "a",
      GROQ_API_KEY: "q",
    });
    expect(ids(clients)).toEqual([
      "gemini:gemini-4-hydrogen",
      "gemini:gemini-3.8-flash",
      "claude:claude-haiku-5-5",
    ]);
  });

  it("設定でモデルの順番を変えられる", () => {
    const clients = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      { settings: { modelOrder: ["gemini-3.1-flash-lite", "gemini-3.8-flash"] } },
    );
    expect(ids(clients)).toEqual(["gemini:gemini-3.1-flash-lite", "gemini:gemini-3.8-flash"]);
  });

  it("ANTHROPIC_API_KEY がなければ Claude を飛ばし、警告を出す。Gemini は残る", () => {
    const log = vi.fn();
    const clients = llmClientsFromEnv({ GEMINI_API_KEY: "g" }, { log });
    expect(ids(clients)).toEqual(["gemini:gemini-4-hydrogen", "gemini:gemini-3.8-flash"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ANTHROPIC_API_KEY"));
  });

  it("GEMINI_API_KEY がなければ Gemini を飛ばし、Claude だけが残る", () => {
    const log = vi.fn();
    const clients = llmClientsFromEnv({ ANTHROPIC_API_KEY: "a" }, { log });
    expect(ids(clients)).toEqual(["claude:claude-haiku-5-5"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("GEMINI_API_KEY"));
  });

  it("どちらのキーもなければ空で、理由をログに出す", () => {
    const log = vi.fn();
    expect(llmClientsFromEnv({}, { log })).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("GEMINI_API_KEY"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ANTHROPIC_API_KEY"));
  });

  it("Hydrogen の thinking は既定で low、モデルごとの設定で変えられる", async () => {
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
    });
    const [hydrogen] = llmClientsFromEnv({ GEMINI_API_KEY: "g" }, { fetch });
    await hydrogen!.generateJson(request);
    const first = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(first.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });

    const [custom] = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      {
        fetch,
        settings: {
          modelOrder: ["gemini-3.8-flash"],
          models: { "gemini-3.8-flash": { thinkingLevel: "medium" } },
        },
      },
    );
    await custom!.generateJson(request);
    const second = JSON.parse(
      (fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(second.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "medium" });
  });

  it("thinking の設定がないモデルには thinkingConfig を付けない", async () => {
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
    });
    const [client] = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      { fetch, settings: { modelOrder: ["gemini-3.8-flash"], models: {} } },
    );
    await client!.generateJson(request);
    const body = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
  });

  it("タイムアウトの値は、モデルごとの設定が効く", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout");
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
    });
    const clients = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      {
        fetch,
        settings: {
          modelOrder: ["gemini-4-hydrogen", "gemini-3.8-flash"],
          models: { "gemini-4-hydrogen": { timeoutMs: 12_345 } },
        },
      },
    );
    await clients[0]!.generateJson(request);
    await clients[1]!.generateJson(request);
    expect(spy.mock.calls.map(([ms]) => ms)).toEqual([12_345, 120_000]);
    spy.mockRestore();
  });
});

describe("段ごとのモデルの設定", () => {
  it("文を書く段の Gemini 4 Hydrogen は thinking が high・180 秒、ほかの段は low・90 秒で送られる", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout");
    const fetch = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }],
    });
    const clients = llmStageClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      {
        fetch,
        settings: {
          modelOrder: ["gemini-4-hydrogen"],
          stageModelOrder: { write: ["gemini-4-hydrogen"] },
        },
      },
    );
    await clients.stages.write![0]!.generateJson(request);
    await clients.default[0]!.generateJson(request);
    const [writeCall, defaultCall] = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(JSON.parse(writeCall![1].body as string).generationConfig.thinkingConfig).toEqual({
      thinkingLevel: "high",
    });
    expect(JSON.parse(defaultCall![1].body as string).generationConfig.thinkingConfig).toEqual({
      thinkingLevel: "low",
    });
    expect(spy.mock.calls.map(([ms]) => ms)).toEqual([180_000, 90_000]);
    spy.mockRestore();
  });
});
