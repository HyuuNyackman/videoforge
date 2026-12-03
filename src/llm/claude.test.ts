import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createClaudeClient,
  LlmError,
  llmClientsFromEnv,
  LlmUsage,
  toClaudeJsonSchema,
} from "./index.js";
import { estimateClaudeCostUsd } from "./models.js";
import { toLlmJsonSchema } from "./schema.js";

const request = {
  system: "sys",
  prompt: "p",
  jsonSchema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
  schemaName: "x",
};

/** SDK が受け取る Messages API の応答を作る */
function message(over: Record<string, unknown> = {}) {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text: '{"a":"b"}' }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 34 },
    ...over,
  };
}

/** 呼び出しを数える、モックの `fetch` (本物の API は呼ばない) */
function reply(body: unknown, status = 200) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
}

function bodyOf(fetch: ReturnType<typeof reply>): Record<string, unknown> {
  const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

describe("createClaudeClient", () => {
  it("スキーマを output_config.format で渡し、effort を付け、サンプリングと thinking は送らない", async () => {
    const fetch = reply(message());
    const client = createClaudeClient({ apiKey: "k", effort: "medium", fetch });
    expect(await client.generateJson(request)).toBe('{"a":"b"}');
    expect(client.id).toBe("claude");
    expect(client.model).toBe("claude-haiku-5-5");
    const body = bodyOf(fetch);
    expect(body["model"]).toBe("claude-haiku-5-5");
    expect(body["max_tokens"]).toBe(16_000);
    expect(body["system"]).toBe("sys");
    expect(body["output_config"]).toEqual({
      effort: "medium",
      format: {
        type: "json_schema",
        schema: { ...request.jsonSchema, additionalProperties: false },
      },
    });
    for (const key of ["output_format", "temperature", "top_p", "top_k", "thinking"]) {
      expect(body).not.toHaveProperty(key);
    }
  });

  it("キーはヘッダーで送り、自動のやり直しはしない (503 でも 1 回だけ)", async () => {
    const fetch = reply(
      { type: "error", error: { type: "api_error", message: "overloaded" } },
      503,
    );
    const error: unknown = await createClaudeClient({ apiKey: "secret-key", fetch })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(fetch).toHaveBeenCalledTimes(1);
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("authorization")).toContain("secret-key");
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ status: 503 });
    expect((error as Error).message).not.toContain("secret-key");
  });

  it("SDK のエラーの型を見分けて LlmError にする", async () => {
    for (const [status, text] of [
      [429, "429"],
      [529, "529"],
      [400, "要求が不正"],
      [401, "認証"],
    ] as const) {
      const fetch = reply({ type: "error", error: { type: "x", message: "m" } }, status);
      const error: unknown = await createClaudeClient({ apiKey: "k", fetch })
        .generateJson(request)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmError);
      expect(error).toMatchObject({ status });
      expect((error as Error).message).toContain(text);
    }
  });

  it("通信の失敗は LlmError で、キーを含めない", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("boom secret-key");
    });
    const error: unknown = await createClaudeClient({ apiKey: "secret-key", fetch })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as Error).message).not.toContain("secret-key");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("thinking のブロックは読み飛ばし、text のブロックだけを返す。トークン数を渡す", async () => {
    const onUsage = vi.fn();
    const fetch = reply(
      message({
        content: [
          { type: "thinking", thinking: "考え中", signature: "s" },
          { type: "text", text: '{"a":' },
          { type: "text", text: '"b"}' },
        ],
      }),
    );
    const text = await createClaudeClient({ apiKey: "k", fetch, onUsage }).generateJson(request);
    expect(text).toBe('{"a":"b"}');
    expect(onUsage).toHaveBeenCalledWith({ inputTokens: 120, outputTokens: 34 });
  });

  it("応答は今と同じ Zod で検証できる", async () => {
    const Output = z.strictObject({ a: z.string() });
    const fetch = reply(message());
    const text = await createClaudeClient({ apiKey: "k", fetch }).generateJson(request);
    expect(Output.parse(JSON.parse(text))).toEqual({ a: "b" });
  });

  it("stop_reason が max_tokens・refusal なら失敗。トークン数は残す", async () => {
    for (const stop_reason of ["max_tokens", "refusal"]) {
      const onUsage = vi.fn();
      const fetch = reply(message({ stop_reason }));
      const error: unknown = await createClaudeClient({ apiKey: "k", fetch, onUsage })
        .generateJson(request)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmError);
      expect((error as Error).message).toContain(
        stop_reason === "refusal" ? "refusal" : "max_tokens",
      );
      expect(onUsage).toHaveBeenCalledTimes(1);
    }
  });

  it("出力が空なら失敗", async () => {
    const fetch = reply(message({ content: [] }));
    await expect(createClaudeClient({ apiKey: "k", fetch }).generateJson(request)).rejects.toThrow(
      /空/,
    );
  });

  it("JSON モードは、スキーマを渡さず、形の説明をプロンプトに足す", async () => {
    const fetch = reply(message());
    await createClaudeClient({ apiKey: "k", fetch }).generateJson({
      ...request,
      responseMode: "json",
    });
    const body = bodyOf(fetch);
    expect(body).not.toHaveProperty("output_config");
    const messages = body["messages"] as { content: string }[];
    expect(messages[0]!.content).toContain(JSON.stringify(request.jsonSchema));
  });
});

describe("Claude Sonnet 5.5", () => {
  it("effort は medium を明示し、thinking・サンプリングは送らない。既定の設定にも入っている", async () => {
    const fetch = reply(message({ model: "claude-sonnet-5-5" }));
    const [, sonnet] = llmClientsFromEnv(
      { ANTHROPIC_API_KEY: "a" },
      { claudeFetch: fetch, settings: { modelOrder: ["claude-haiku-5-5", "claude-sonnet-5-5"] } },
    );
    expect(sonnet!.model).toBe("claude-sonnet-5-5");
    await sonnet!.generateJson(request);
    const body = bodyOf(fetch);
    expect(body["model"]).toBe("claude-sonnet-5-5");
    expect(body["output_config"]).toMatchObject({ effort: "medium" });
    for (const key of ["thinking", "temperature", "top_p", "top_k"]) {
      expect(body).not.toHaveProperty(key);
    }
  });

  it("概算の費用は、Sonnet が入力 $2・出力 $10、Haiku は 100K を超えると高い単価", () => {
    expect(estimateClaudeCostUsd("claude-sonnet-5-5", 1_000_000, 1_000_000)).toBe(12);
    expect(estimateClaudeCostUsd("claude-sonnet-5-5", 200_000, 0)).toBeCloseTo(0.4);
    expect(estimateClaudeCostUsd("claude-haiku-5-5", 100_000, 10_000)).toBeCloseTo(0.015);
    expect(estimateClaudeCostUsd("claude-haiku-5-5", 200_000, 10_000)).toBeCloseTo(0.125);
    expect(estimateClaudeCostUsd("claude-unknown", 1, 1)).toBeUndefined();
  });
});

describe("toClaudeJsonSchema", () => {
  it("オブジェクトすべてに additionalProperties: false を足し、項目名は書き換えない", () => {
    const out = toClaudeJsonSchema(
      toLlmJsonSchema({
        type: "object",
        properties: {
          type: { type: "string" },
          items: { type: "array", items: { type: "object", properties: {}, minItems: 1 } },
          choice: { oneOf: [{ type: "object", properties: { k: { const: "a" } } }] },
        },
      }),
    );
    expect(out).toEqual({
      type: "object",
      additionalProperties: false,
      properties: {
        type: { type: "string" },
        items: {
          type: "array",
          items: { type: "object", properties: {}, additionalProperties: false },
        },
        choice: {
          anyOf: [
            { type: "object", properties: { k: { const: "a" } }, additionalProperties: false },
          ],
        },
      },
    });
  });
});

describe("llmClientsFromEnv の Claude", () => {
  it("設定の effort を送り、トークン数を LlmUsage に足す", async () => {
    const fetch = reply(message());
    const usage = new LlmUsage(10);
    const [claude] = llmClientsFromEnv(
      { ANTHROPIC_API_KEY: "a" },
      {
        usage,
        claudeFetch: fetch,
        settings: { models: { "claude-haiku-5-5": { effort: "low" } } },
      },
    );
    await claude!.generateJson(request);
    expect(bodyOf(fetch)["output_config"]).toMatchObject({ effort: "low" });
    expect([usage.inputTokens, usage.outputTokens]).toEqual([120, 34]);
  });
});
