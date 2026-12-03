import { describe, expect, it, vi } from "vitest";
import { classifyQuota429, createGeminiClient, LlmError } from "./index.js";

const body = (details: unknown[]) =>
  JSON.stringify({
    error: {
      code: 429,
      message: "You exceeded your current quota, please check your plan and billing details.",
      status: "RESOURCE_EXHAUSTED",
      details,
    },
  });
const failure = (...quotaIds: string[]) => ({
  "@type": "type.googleapis.com/google.rpc.QuotaFailure",
  violations: quotaIds.map((quotaId) => ({ quotaId })),
});
const retryInfo = (retryDelay: string) => ({
  "@type": "type.googleapis.com/google.rpc.RetryInfo",
  retryDelay,
});

describe("classifyQuota429", () => {
  it("1 日の枠は使い切り", () => {
    expect(
      classifyQuota429(
        body([failure("GenerateRequestsPerDayPerProjectPerModel-FreeTier"), retryInfo("28s")]),
      ),
    ).toEqual({ kind: "exhausted" });
  });

  it("1 分あたりは rate", () => {
    expect(
      classifyQuota429(
        body([failure("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), retryInfo("28s")]),
      ),
    ).toEqual({ kind: "rate" });
    expect(
      classifyQuota429(body([failure("GenerateContentInputTokensPerModelPerMinute-FreeTier")])),
    ).toEqual({ kind: "rate" });
  });

  it("1 日と 1 分が両方あれば使い切り", () => {
    expect(classifyQuota429(body([failure("XPerMinute-FreeTier", "XPerDay-FreeTier")]))).toEqual({
      kind: "exhausted",
    });
  });

  it("見分けられないとき (本文が JSON でない・details がない・知らない quotaId) は使い切り", () => {
    expect(classifyQuota429("Too Many Requests")).toEqual({ kind: "exhausted" });
    expect(classifyQuota429(body([]))).toEqual({ kind: "exhausted" });
    expect(classifyQuota429(body([failure("Something-New")]))).toEqual({ kind: "exhausted" });
  });
});

describe("Gemini の 429", () => {
  const request = { system: "s", prompt: "p", jsonSchema: {}, schemaName: "x" };
  const call = async (text: string) => {
    const fetch = vi.fn(async () => new Response(text, { status: 429 }));
    return createGeminiClient({ apiKey: "k", fetch })
      .generateJson(request)
      .catch((e: unknown) => e as LlmError);
  };

  it("1 日の使い切りと 1 分あたりの上限を見分ける", async () => {
    const daily = await call(body([failure("GenerateRequestsPerDayPerProjectPerModel-FreeTier")]));
    expect(daily).toMatchObject({ status: 429, quota: "exhausted" });
    const perMinute = await call(
      body([failure("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), retryInfo("7s")]),
    );
    expect(perMinute).toMatchObject({ status: 429, quota: "rate" });
  });
});
