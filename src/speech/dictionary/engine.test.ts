import { describe, expect, it } from "vitest";
import { createUserDictClient } from "./engine.js";
import { parsePronunciationDictionary } from "./schema.js";

interface Call {
  method: string;
  url: URL;
}

function mockEngine(existing: Record<string, object> = {}, failOn?: string) {
  const calls: Call[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    if (failOn === `${method} ${url.pathname}`) return new Response("boom", { status: 500 });
    if (method === "GET") return Response.json(existing);
    if (method === "POST") return Response.json("new-uuid");
    return new Response(null, { status: 204 });
  };
  return {
    calls,
    client: createUserDictClient({ baseUrl: "http://engine:50021/", fetch: fetchMock }),
  };
}

const { entries } = parsePronunciationDictionary({
  version: 1,
  entries: [
    { surface: "Remotion", reading: "リモーション", accentType: 3, priority: 7 },
    { surface: "CLI", reading: "シーエルアイ", accentType: 0, wordType: "COMMON_NOUN" },
    { surface: "Node.js", reading: "ノードジェーエス", mode: "replace" },
  ],
});

describe("replaceUserDict", () => {
  it("今の語を消してから、dict の語だけを追加する", async () => {
    const { calls, client } = mockEngine({ "uuid-1": {}, "uuid-2": {} });
    await client.replaceUserDict(entries);
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      "GET /user_dict",
      "DELETE /user_dict_word/uuid-1",
      "DELETE /user_dict_word/uuid-2",
      "POST /user_dict_word",
      "POST /user_dict_word",
    ]);
    expect(Object.fromEntries(calls[3]!.url.searchParams)).toEqual({
      surface: "Remotion",
      pronunciation: "リモーション",
      accent_type: "3",
      word_type: "PROPER_NOUN",
      priority: "7",
    });
    expect(Object.fromEntries(calls[4]!.url.searchParams)).toMatchObject({
      surface: "CLI",
      accent_type: "0",
      word_type: "COMMON_NOUN",
      priority: "5",
    });
  });

  it("空の配列で辞書を空にできる", async () => {
    const { calls, client } = mockEngine({ "uuid-1": {} });
    await client.replaceUserDict([]);
    expect(calls.map((c) => c.method)).toEqual(["GET", "DELETE"]);
  });

  it("エンジンがエラーを返したら、状態を含めて投げる", async () => {
    const { client } = mockEngine({}, "POST /user_dict_word");
    await expect(client.replaceUserDict(entries)).rejects.toThrow(/POST \/user_dict_word 500 boom/);
  });
});

describe("getUserDict", () => {
  it("エンジンの語を辞書の項目に直す (全角の表記は半角に戻す)", async () => {
    const word = (over: object) => ({
      priority: 5,
      part_of_speech: "名詞",
      part_of_speech_detail_1: "固有名詞",
      pronunciation: "エーアイ",
      accent_type: 0,
      ...over,
    });
    const { client } = mockEngine({
      a: word({ surface: "ＡＩ" }),
      b: word({ surface: "走る", part_of_speech: "動詞", part_of_speech_detail_1: "自立" }),
      c: word({ surface: "さん", part_of_speech_detail_1: "接尾" }),
    });
    const got = await client.getUserDict();
    expect(got.map((e) => [e.surface, e.wordType])).toEqual([
      ["AI", "PROPER_NOUN"],
      ["走る", "VERB"],
      ["さん", "SUFFIX"],
    ]);
    expect(got[0]).toMatchObject({ reading: "エーアイ", accentType: 0, priority: 5, mode: "dict" });
  });
});
