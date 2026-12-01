import { describe, expect, it, vi } from "vitest";
import { createGeminiClient, llmClientsFromEnv, toLlmJsonSchema, LlmError } from "./index.js";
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
});

describe("llmClientsFromEnv", () => {
  const ids = (clients: { id: string; model: string }[]) =>
    clients.map((client) => `${client.id}:${client.model}`);

  it("既定は 4 Hydrogen → 3.8 Flash → 3.6 Flash → 3.5 Flash Lite の 4 つで、Groq はない", () => {
    const clients = llmClientsFromEnv({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" });
    expect(ids(clients)).toEqual([
      "gemini:gemini-4-hydrogen",
      "gemini:gemini-3.8-flash",
      "gemini:gemini-3.6-flash",
      "gemini:gemini-3.5-flash-lite",
    ]);
    expect(ids(clients).some((id) => id.startsWith("groq"))).toBe(false);
  });

  it("設定でモデルの順番を変えられる", () => {
    const clients = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      { settings: { geminiModels: ["gemini-3.1-flash-lite", "gemini-3.8-flash"] } },
    );
    expect(ids(clients)).toEqual(["gemini:gemini-3.1-flash-lite", "gemini:gemini-3.8-flash"]);
  });

  it("キーがなければ空で、理由をログに出す", () => {
    const log = vi.fn();
    expect(llmClientsFromEnv({}, { log })).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("GEMINI_API_KEY"));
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
          geminiModels: ["gemini-3.8-flash"],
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
      { fetch, settings: { geminiModels: ["gemini-3.6-flash"] } },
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
          geminiModels: ["gemini-4-hydrogen", "gemini-3.8-flash"],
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
