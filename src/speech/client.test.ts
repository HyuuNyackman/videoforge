import { describe, expect, it } from "vitest";
import { EngineUnavailableError, createSpeechEngineClient, waitReady } from "./client.js";
import { mockEngine } from "./testing.js";

describe("createSpeechEngineClient", () => {
  it("話者の一覧を、歌のスタイルを除いて読む", async () => {
    const engine = mockEngine();
    const client = createSpeechEngineClient({ baseUrl: "http://x:1/", fetch: engine.fetch });
    expect(await client.listVoices()).toEqual([
      { speakerName: "テスト話者", speakerUuid: "uuid-1", styleName: "ノーマル", styleId: 1 },
      { speakerName: "テスト話者", speakerUuid: "uuid-1", styleName: "あまあま", styleId: 2 },
    ]);
  });

  it("type のない版 (AivisSpeech など) は全部のスタイルを読み上げに使う", async () => {
    const engine = mockEngine({
      speakers: [{ name: "A", speaker_uuid: "u", styles: [{ name: "n", id: 7 }] }],
    });
    const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
    expect((await client.listVoices()).map((v) => v.styleId)).toEqual([7]);
  });

  it("audio_query の結果に話速を入れて synthesis に渡し、WAV を返す", async () => {
    const engine = mockEngine();
    const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
    const wav = await client.synthesize({ text: "こんにちは", styleId: 2, speedScale: 1.2 });
    expect(wav.byteLength).toBeGreaterThan(44);
    const [query, synth] = engine.calls;
    expect(query!.url.searchParams.get("text")).toBe("こんにちは");
    expect(query!.url.searchParams.get("speaker")).toBe("2");
    expect(synth!.url.searchParams.get("speaker")).toBe("2");
    expect(JSON.parse(synth!.body!)).toMatchObject({ speedScale: 1.2 });
  });

  it("話速が 1 のときはエンジンの既定の値を変えない", async () => {
    const engine = mockEngine();
    const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
    await client.synthesize({ text: "a", styleId: 1, speedScale: 1 });
    expect(JSON.parse(engine.calls[1]!.body!)).toMatchObject({ speedScale: 1 });
  });

  it("接続できないときは EngineUnavailableError", async () => {
    const client = createSpeechEngineClient({
      baseUrl: "http://x",
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    await expect(client.health()).rejects.toBeInstanceOf(EngineUnavailableError);
  });

  it("抑揚と話速を AudioQuery に入れて合成する。1 のときは入れない", async () => {
    const engine = mockEngine();
    const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
    const body = () =>
      JSON.parse(engine.calls.filter((c) => c.url.pathname === "/synthesis").at(-1)!.body!);
    await client.synthesize({ text: "a", styleId: 13, intonationScale: 1.2, speedScale: 1.1 });
    expect(body()).toMatchObject({ intonationScale: 1.2, speedScale: 1.1 });
    await client.synthesize({ text: "a", styleId: 13, intonationScale: 1 });
    expect(body().intonationScale).toBeUndefined();
  });

  it("応答が失敗のときは、API とステータスを含むエラー", async () => {
    const engine = mockEngine({ failOn: { call: "POST /synthesis" } });
    const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
    await expect(client.synthesize({ text: "a", styleId: 1 })).rejects.toThrow(
      /POST \/synthesis.* 500/,
    );
  });
});

describe("waitReady", () => {
  it("答えるまで待つ", async () => {
    let n = 0;
    const fake = (async () => {
      if (++n < 3) throw new Error("refused");
      return new Response('"0.0.0"');
    }) as unknown as typeof fetch;
    await waitReady("http://x", 10_000, fake, async () => {});
    expect(n).toBe(3);
  });

  it("時間内に答えなければエラー", async () => {
    const fake = (async () => {
      throw new Error("refused");
    }) as unknown as typeof fetch;
    await expect(waitReady("http://x", -1, fake, async () => {})).rejects.toThrow("起動しません");
  });
});
