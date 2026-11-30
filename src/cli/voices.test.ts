import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mockEngine } from "../speech/testing.js";
import { main } from "./main.js";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "vf-voices-"));
  const dictionary = join(dir, "pronunciation.json");
  await writeFile(
    dictionary,
    JSON.stringify({
      version: 1,
      entries: [{ surface: "CLI", reading: "シーエルアイ", accentType: 0 }],
    }),
  );
  const lines: string[] = [];
  const engine = mockEngine();
  const env = {
    log: (m: string) => lines.push(m),
    env: {} as Record<string, string>,
    fetch: engine.fetch,
    now: () => new Date("2026-11-30T00:00:00Z"),
  };
  return { dir, dictionary, lines, engine, env };
}

describe("vf voices", () => {
  it("list: 話者とスタイルの表を出す (歌のスタイルは除く)", async () => {
    const t = await setup();
    expect(await main(["voices", "list", "--engine", "voicevox"], t.env)).toBe(0);
    expect(t.lines.join("\n")).toBe(
      "engine\tid\tspeaker\tstyle\nvoicevox\t1\tテスト話者\tノーマル\nvoicevox\t2\tテスト話者\tあまあま",
    );
  });

  it("エンジンが動いていないときは、起動の方法を出して止まる", async () => {
    const t = await setup();
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(
      await main(["voices", "list", "--engine", "aivisspeech"], { ...t.env, fetch: down }),
    ).toBe(1);
    const out = t.lines.join("\n");
    expect(out).toContain("AivisSpeech のエンジンに接続できません: http://127.0.0.1:10101");
    expect(out).toContain(
      "docker run --rm -p 10101:10101 ghcr.io/aivis-project/aivisspeech-engine",
    );
    expect(out).toContain("--aivisspeech-url");
  });

  it("audition もエンジンが動いていなければ、合成せずに止まる", async () => {
    const t = await setup();
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const code = await main(
      [
        "voices",
        "audition",
        "--voices",
        "1",
        "--out",
        join(t.dir, "out"),
        "--dictionary",
        t.dictionary,
      ],
      { ...t.env, fetch: down },
    );
    expect(code).toBe(1);
    expect(t.lines.join("\n")).toContain("VOICEVOX のエンジンに接続できません");
    await expect(readdir(join(t.dir, "out"))).rejects.toThrow();
  });

  it("audition: WAV・results.csv・index.html を出す", async () => {
    const t = await setup();
    const out = join(t.dir, "out");
    const code = await main(
      [
        "voices",
        "audition",
        "--voices",
        "1,2",
        "--text",
        "CLI の話",
        "--out",
        out,
        "--dictionary",
        t.dictionary,
      ],
      t.env,
    );
    expect(code).toBe(0);
    const files = (await readdir(out)).toSorted();
    expect(files.filter((f) => f.endsWith(".wav"))).toHaveLength(4);
    expect(files).toContain("results.csv");
    expect(files).toContain("index.html");
    const csv = await readFile(join(out, "results.csv"), "utf8");
    expect(csv.split("\n")).toHaveLength(4 + 3); // CPU の行・見出し・4 件・末尾の空
  });

  it("既定の出力先は audition/<日時>", async () => {
    const t = await setup();
    const out = join(t.dir, "base");
    await main(
      [
        "voices",
        "say",
        "CLI",
        "--engine",
        "voicevox",
        "--voice",
        "1",
        "--dict",
        "off",
        "--out",
        out,
        "--dictionary",
        t.dictionary,
      ],
      t.env,
    );
    expect((await readdir(out)).filter((f) => f.endsWith(".wav"))).toEqual([
      "voicevox__テスト話者-ノーマル__1__say__nodict.wav",
    ]);
  });

  it("存在しない声の ID と、不正な --dict は使い方を出して 2 で終わる", async () => {
    const t = await setup();
    expect(
      await main(["voices", "audition", "--voices", "999", "--dictionary", t.dictionary], t.env),
    ).toBe(2);
    expect(t.lines.join("\n")).toContain("999");
    expect(
      await main(
        ["voices", "audition", "--voices", "1", "--dict", "maybe", "--dictionary", t.dictionary],
        t.env,
      ),
    ).toBe(2);
  });
});
