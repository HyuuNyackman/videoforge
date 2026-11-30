import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSpeechEngineClient } from "../client.js";
import { createUserDictClient, parsePronunciationDictionary } from "../dictionary/index.js";
import { mockEngine, type MockEngineOptions } from "../testing.js";
import { auditionTimestamp, sanitizeName, wavFileName } from "./naming.js";
import { renderCsv, renderHtml } from "./output.js";
import { median, rtf } from "./rtf.js";
import { runAudition, type AuditionTarget } from "./run.js";

const { entries } = parsePronunciationDictionary({
  version: 1,
  entries: [
    { surface: "Remotion", reading: "リモーション", accentType: 3 },
    { surface: "Node.js", reading: "ノードジェーエス", mode: "replace" },
  ],
});
const sentences = [{ id: "s1", text: "Remotion と Node.js の話" }];

async function setup(options: MockEngineOptions = {}) {
  const engine = mockEngine(options);
  const client = createSpeechEngineClient({ baseUrl: "http://x", fetch: engine.fetch });
  const target: AuditionTarget = {
    engine: "voicevox",
    client,
    userDict: createUserDictClient({ baseUrl: "http://x", fetch: engine.fetch }),
    voices: (await client.listVoices()).slice(0, 1),
  };
  return { engine, target, outDir: await mkdtemp(join(tmpdir(), "audition-")) };
}

const base = { sentences, entries, speed: 1, repeat: 1 } as const;

describe("runAudition: 辞書のありとなし", () => {
  it("both なら、辞書あり・なしの 2 つの WAV ができる", async () => {
    const { target, outDir } = await setup();
    const rows = await runAudition({ ...base, targets: [target], dict: "both", outDir });
    expect(rows.map((r) => r.wavFile).toSorted()).toEqual([
      "voicevox__テスト話者-ノーマル__1__s1__dict.wav",
      "voicevox__テスト話者-ノーマル__1__s1__nodict.wav",
    ]);
    expect((await readdir(outDir)).toSorted()).toEqual(rows.map((r) => r.wavFile).toSorted());
  });

  it("on は辞書の語を入れ、置き換えの語は文を置き換えて合成する。off は空の辞書", async () => {
    const { engine, target, outDir } = await setup();
    await runAudition({ ...base, targets: [target], dict: "both", outDir });
    const texts = engine.calls
      .filter((c) => c.url.pathname === "/audio_query")
      .map((c) => c.url.searchParams.get("text"));
    expect(texts).toContain("Remotion と Node.js の話");
    expect(texts).toContain("Remotion と ノードジェーエス の話");
    const posted = engine.calls.filter(
      (c) => c.method === "POST" && c.url.pathname === "/user_dict_word",
    );
    expect(posted.map((c) => c.url.searchParams.get("surface"))).toEqual(["Remotion"]);
  });
});

describe("runAudition: ユーザー辞書の退避と復元", () => {
  const userDict = {
    "u-1": {
      surface: "自分の語",
      pronunciation: "ジブンノゴ",
      accent_type: 1,
      priority: 5,
      part_of_speech: "名詞",
      part_of_speech_detail_1: "固有名詞",
    },
  };

  it("終わったら元の辞書に戻る", async () => {
    const { engine, target, outDir } = await setup({ userDict });
    await runAudition({ ...base, targets: [target], dict: "both", outDir });
    expect(engine.surfaces()).toEqual(["自分の語"]);
  });

  it("合成が途中で失敗しても、元の辞書に戻り、元の失敗を投げる", async () => {
    const { engine, target, outDir } = await setup({
      userDict,
      failOn: { call: "POST /synthesis", at: 3 },
    });
    await expect(runAudition({ ...base, targets: [target], dict: "both", outDir })).rejects.toThrow(
      /POST \/synthesis.* 500/,
    );
    expect(engine.surfaces()).toEqual(["自分の語"]);
  });

  it("辞書を入れ替える途中 (全部消した後) で失敗しても、元の辞書に戻る", async () => {
    // 1 回目の追加 (on の Remotion) で失敗: 消した後なので、戻さないと辞書が空になる
    const { engine, target, outDir } = await setup({
      userDict,
      failOn: { call: "POST /user_dict_word", at: 1 },
    });
    await expect(runAudition({ ...base, targets: [target], dict: "on", outDir })).rejects.toThrow(
      /POST \/user_dict_word.* 500/,
    );
    expect(engine.surfaces()).toEqual(["自分の語"]);
  });

  it("元に戻すのにも失敗したら、退避した内容をファイルに残して知らせる", async () => {
    const { target, outDir } = await setup({
      userDict,
      failOn: { call: "POST /user_dict_word", always: true },
    });
    await expect(runAudition({ ...base, targets: [target], dict: "on", outDir })).rejects.toThrow(
      "元に戻せませんでした",
    );
    const backup = JSON.parse(
      await readFile(join(outDir, "user-dict-backup-voicevox.json"), "utf8"),
    );
    expect(backup).toMatchObject([{ surface: "自分の語", reading: "ジブンノゴ" }]);
  });
});

describe("RTF", () => {
  it("rtf は合成の秒数 ÷ 音声の秒数", () => {
    expect(rtf(1, 4)).toBe(0.25);
    expect(rtf(1, 0)).toBeNaN();
  });

  it("median は奇数・偶数・空を扱う", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  it("声ごとの最初の 1 回 (温め) は測らず、残りの中央値を使う", async () => {
    const { target, outDir } = await setup({ wavMs: 2000 });
    // 時計: 呼び出しのたびに、決めた経過時間 (秒) を進める。温めの時計は読まれない
    const elapsed = [1, 3, 2]; // repeat 3 回の合成の秒数
    let now = 0;
    let reads = 0;
    const clock = () => {
      reads++;
      if (reads % 2 === 1) return now;
      now += elapsed[(reads / 2 - 1) % 3]! * 1000;
      return now;
    };
    const rows = await runAudition({
      ...base,
      repeat: 3,
      targets: [target],
      dict: "off",
      outDir,
      clock,
    });
    expect(reads).toBe(6); // 温めの 1 回は時計を読まない
    expect(rows).toHaveLength(1);
    expect(rows[0]!.synthSeconds).toBe(2);
    expect(rows[0]!.audioSeconds).toBe(2);
    expect(rows[0]!.rtf).toBe(1);
  });

  it("温めの合成は声ごとに 1 回だけ", async () => {
    const { engine, target, outDir } = await setup();
    await runAudition({ ...base, repeat: 2, targets: [target], dict: "both", outDir });
    // 温め 1 + (off 2 回 + on 2 回)
    expect(engine.calls.filter((c) => c.url.pathname === "/synthesis")).toHaveLength(5);
  });
});

describe("出力", () => {
  it("ファイル名は、使えない文字を _ に替える", () => {
    expect(sanitizeName('a/b:c *d?"e<f>g|h\\i j')).toBe("a_b_c_d_e_f_g_h_i_j");
    expect(
      wavFileName({
        engine: "aivisspeech",
        speakerName: "A/B",
        styleName: "ノー マル",
        styleId: 7,
        sentenceId: "s1",
        dict: "on",
      }),
    ).toBe("aivisspeech__A_B-ノー_マル__7__s1__dict.wav");
  });

  it("出力のディレクトリ名は日本時間の日時", () => {
    expect(auditionTimestamp(new Date("2026-11-30T15:04:05Z"))).toBe("20261201-000405");
  });

  it("results.csv は先頭に CPU の行があり、セルをエスケープする", () => {
    const csv = renderCsv(
      [
        {
          engine: "voicevox",
          speakerName: 'A,"B"',
          styleName: "n",
          styleId: 1,
          sentenceId: "s1",
          dict: "on",
          chars: 10,
          audioSeconds: 2,
          synthSeconds: 0.5,
          rtf: 0.25,
          wavFile: "x.wav",
        },
      ],
      { cpu: "Test CPU", cores: 8 },
    );
    expect(csv.split("\n")).toEqual([
      "# cpu: Test CPU, cores: 8",
      "engine,speaker,style,style_id,sentence_id,dict,chars,audio_seconds,synth_seconds,rtf",
      'voicevox,"A,""B""",n,1,s1,dict,10,2.000,0.500,0.250',
      "",
    ]);
  });

  it("index.html は WAV の再生部品と、効いた辞書の語を含み、文をエスケープする", async () => {
    const { target, outDir } = await setup();
    const rows = await runAudition({ ...base, targets: [target], dict: "both", outDir });
    const html = renderHtml({
      rows,
      sentences: [{ id: "s1", text: "Remotion と <b>Node.js</b>" }],
      entries,
      machine: { cpu: "Test CPU", cores: 8 },
      generatedAt: "2026-11-30T00:00:00Z",
    });
    expect(html).toContain("<audio controls");
    expect(html).toContain("voicevox__%E3%83%86%E3%82%B9%E3%83%88%E8%A9%B1%E8%80%85-");
    expect(html).toContain("Remotion → リモーション");
    expect(html).toContain("&lt;b&gt;Node.js&lt;/b&gt;");
    expect(html).not.toContain("<b>Node.js</b>");
  });
});
