import { describe, expect, it } from "vitest";
import { fixtureScript } from "./fixture.js";
import { generateScript, ScriptGenerationError } from "./generate.js";
import { LlmError } from "../llm/index.js";
import { emptyDictionary, mockClient, topic } from "./testing.js";

const good = JSON.stringify(fixtureScript(topic.key));
const invalid = JSON.stringify({ schemaVersion: 1 });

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
});
