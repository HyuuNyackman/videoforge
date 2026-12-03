import { describe, expect, it } from "vitest";
import { createSpeechEngineClient } from "./client.js";
import { parsePronunciationDictionary, createUserDictClient } from "./dictionary/index.js";
import { speechCredits } from "./credit.js";
import { mergeEntries, synthesizeLines } from "./synth.js";
import { mockEngine, type MockEngineOptions } from "./testing.js";

const dictionary = parsePronunciationDictionary({
  version: 1,
  entries: [
    { surface: "Remotion", reading: "リモーション", accentType: 3 },
    { surface: "Node.js", reading: "ノードジェーエス", mode: "replace" },
  ],
}).entries;

function setup(options: MockEngineOptions = {}) {
  const engine = mockEngine({
    userDict: {
      u1: {
        surface: "既存",
        pronunciation: "キゾン",
        accent_type: 0,
        priority: 5,
        part_of_speech: "名詞",
        part_of_speech_detail_1: "固有名詞",
      },
    },
    ...options,
  });
  const baseUrl = "http://engine:50021";
  return {
    engine,
    client: createSpeechEngineClient({ baseUrl, fetch: engine.fetch }),
    userDict: createUserDictClient({ baseUrl, fetch: engine.fetch }),
  };
}

const lines = [
  { id: "a", speaker: "narrator", text: "Node.js と Remotion の話です。" },
  { id: "b", speaker: "narrator", text: "二つ目です。" },
];

describe("synthesizeLines", () => {
  it("抑揚をクライアントへ渡す", async () => {
    const { engine, client, userDict } = setup();
    await synthesizeLines({
      client,
      userDict,
      dictionary,
      proposals: [],
      lines,
      styleIdFor: () => 13,
      intonation: 1.2,
    });
    const bodies = engine.calls.filter((c) => c.url.pathname === "/synthesis");
    expect(bodies).toHaveLength(2);
    for (const call of bodies) expect(JSON.parse(call.body!).intonationScale).toBe(1.2);
  });

  it("辞書の登録に失敗しても、警告を出して合成を続ける", async () => {
    const { engine, client, userDict } = setup({
      failOn: { call: "POST /user_dict_word", at: 1 },
    });
    const logs: string[] = [];
    const spoken = await synthesizeLines({
      client,
      userDict,
      dictionary,
      proposals: [],
      lines,
      styleIdFor: () => 3,
      log: (m) => logs.push(m),
    });
    expect(spoken.size).toBe(2);
    expect(logs.join("\n")).toContain("警告: ユーザー辞書への登録に失敗しました");
    // 途中まで入った語は戻り、元の辞書に戻る
    expect(engine.surfaces()).toEqual(["既存"]);
  });

  it("辞書を読めなくても、警告を出して合成を続ける", async () => {
    const { client, userDict } = setup({ failOn: { call: "GET /user_dict", at: 1 } });
    const logs: string[] = [];
    const spoken = await synthesizeLines({
      client,
      userDict,
      dictionary,
      proposals: [],
      lines,
      styleIdFor: () => 3,
      log: (m) => logs.push(m),
    });
    expect(spoken.size).toBe(2);
    expect(logs.join("\n")).toContain("警告");
  });

  it("辞書と読みの案をユーザー辞書に入れて合成し、終わったら元に戻す", async () => {
    const { engine, client, userDict } = setup();
    let during: string[] = [];
    const wrapped = {
      synthesize: async (r: Parameters<typeof client.synthesize>[0]) => {
        during = engine.surfaces();
        return client.synthesize(r);
      },
    };
    const spoken = await synthesizeLines({
      client: wrapped,
      userDict,
      dictionary,
      proposals: [{ surface: "Zod", reading: "ゾッド" }],
      lines,
      styleIdFor: () => 3,
    });
    // dict の語と案が入り (replace の語は入らない)、既存の語は合成のあいだ消える
    expect(during.map((s) => s.normalize("NFKC")).sort()).toEqual(["Remotion", "Zod"]);
    expect(engine.surfaces()).toEqual(["既存"]);
    expect(spoken.get("a")?.durationMs).toBe(2000);
  });

  it("mode: replace の語は合成に渡す文だけを置き換える", async () => {
    const { engine, client, userDict } = setup();
    await synthesizeLines({
      client,
      userDict,
      dictionary,
      proposals: [],
      lines,
      styleIdFor: () => 3,
    });
    const queries = engine.calls.filter((c) => c.url.pathname === "/audio_query");
    expect(queries[0]!.url.searchParams.get("text")).toBe(
      "ノードジェーエス と Remotion の話です。",
    );
    expect(lines[0]!.text).toContain("Node.js");
  });

  it("話し手ごとのスタイルの ID と話速をエンジンに渡す", async () => {
    const { engine, client, userDict } = setup();
    await synthesizeLines({
      client,
      userDict,
      dictionary: [],
      proposals: [],
      lines: [lines[1]!],
      styleIdFor: () => 7,
      speed: 1.2,
    });
    const query = engine.calls.find((c) => c.url.pathname === "/audio_query")!;
    expect(query.url.searchParams.get("speaker")).toBe("7");
    const synth = engine.calls.find((c) => c.url.pathname === "/synthesis")!;
    expect(JSON.parse(synth.body!)).toMatchObject({ speedScale: 1.2 });
  });

  it("合成が失敗しても、ユーザー辞書は元に戻る", async () => {
    const { engine, client, userDict } = setup({ failOn: { call: "POST /synthesis", at: 2 } });
    await expect(
      synthesizeLines({ client, userDict, dictionary, proposals: [], lines, styleIdFor: () => 3 }),
    ).rejects.toThrow("/synthesis");
    expect(engine.surfaces()).toEqual(["既存"]);
  });

  it("元に戻せないときは、そのことを知らせるエラーにする", async () => {
    // 入れるときの POST (1 回目) は通り、戻すときの POST (2 回目) が落ちる
    const { client, userDict } = setup({ failOn: { call: "POST /user_dict_word", at: 2 } });
    await expect(
      synthesizeLines({ client, userDict, dictionary, proposals: [], lines, styleIdFor: () => 3 }),
    ).rejects.toThrow("元に戻せませんでした");
  });
});

describe("mergeEntries", () => {
  it("辞書と重なる案と、使えない案は入れない", () => {
    const merged = mergeEntries(dictionary, [
      { surface: "remotion", reading: "ベツノヨミ" },
      { surface: "Zod", reading: "ゾッド" },
      { surface: "Bad", reading: "bad" },
    ]);
    expect(merged.map((e) => e.surface)).toEqual(["Remotion", "Node.js", "Zod"]);
    expect(merged[2]).toMatchObject({ accentType: 0, mode: "dict" });
  });
});

describe("speechCredits", () => {
  it("VOICEVOX:<キャラ名> を、重なりなく返す", () => {
    expect(speechCredits("voicevox", ["ずんだもん", "四国めたん", "ずんだもん"])).toEqual([
      "VOICEVOX:ずんだもん",
      "VOICEVOX:四国めたん",
    ]);
    expect(speechCredits("aivisspeech", ["A"])).toEqual(["AivisSpeech:A"]);
  });
});
