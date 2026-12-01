import { describe, expect, it, vi } from "vitest";
import {
  createGeminiClient,
  createGroqClient,
  llmClientsFromEnv,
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

describe("createGroqClient", () => {
  it("json_schema で送り、本文を返す", async () => {
    const fetch = reply({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] });
    const client = createGroqClient({ apiKey: "g", fetch });
    expect(await client.generateJson(request)).toBe("{}");
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer g");
    const body = JSON.parse(init.body as string);
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.name).toBe("script");
  });

  it("finish_reason が length なら LlmError", async () => {
    const fetch = reply({ choices: [{ finish_reason: "length", message: { content: "{" } }] });
    await expect(createGroqClient({ apiKey: "g", fetch }).generateJson(request)).rejects.toThrow(
      LlmError,
    );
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

  it("既定は 4 Hydrogen → 3.8 Flash → 3.6 Flash → 3.5 Flash Lite、最後に Groq", () => {
    const clients = llmClientsFromEnv({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" });
    expect(ids(clients)).toEqual([
      "gemini:gemini-4-hydrogen",
      "gemini:gemini-3.8-flash",
      "gemini:gemini-3.6-flash",
      "gemini:gemini-3.5-flash-lite",
      "groq:openai/gpt-oss-120b",
    ]);
  });

  it("設定でモデルの順番を変えられる", () => {
    const clients = llmClientsFromEnv(
      { GEMINI_API_KEY: "g" },
      { geminiModels: ["gemini-3.1-flash-lite", "gemini-3.8-flash"] },
    );
    expect(ids(clients)).toEqual(["gemini:gemini-3.1-flash-lite", "gemini:gemini-3.8-flash"]);
  });

  it("GROQ_API_KEY がなければ警告だけで、Groq は入らない", () => {
    const log = vi.fn();
    const clients = llmClientsFromEnv({ GEMINI_API_KEY: "g" }, { log });
    expect(clients.some((client) => client.id === "groq")).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("GROQ_API_KEY"));
  });

  it("キーが 1 つもなければ空", () => {
    expect(llmClientsFromEnv({})).toEqual([]);
  });
});
