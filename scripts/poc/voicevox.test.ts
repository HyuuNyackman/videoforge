import { describe, expect, it } from "vitest";
import { synthesize } from "./voicevox.js";

describe("synthesize", () => {
  it("audio_query の結果を synthesis に渡して WAV を受け取る", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body });
      if (url.includes("/audio_query")) return Response.json({ q: 1 });
      return new Response(new Uint8Array([1, 2, 3]));
    }) as unknown as typeof fetch;
    const wav = await synthesize("http://x", "こんにちは", 3, fake);
    expect([...wav]).toEqual([1, 2, 3]);
    expect(calls[0]!.url).toContain("speaker=3");
    expect(decodeURIComponent(calls[0]!.url)).toContain("text=こんにちは");
    expect(calls[1]!.body).toBe('{"q":1}');
  });

  it("失敗はエラー", async () => {
    const fake = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    await expect(synthesize("http://x", "a", 1, fake)).rejects.toThrow("audio_query");
  });
});
