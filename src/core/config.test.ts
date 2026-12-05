import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { speechCredits } from "../speech/credit.js";
import {
  ConfigError,
  SHORTS_LIMIT_MS,
  applyFormatsOverride,
  loadConfig,
  parseConfig,
  shortsTargetChars,
} from "./config.js";

describe("同梱の設定の声", () => {
  it("青山龍星 (ノーマル) で、概要欄のクレジットが VOICEVOX:青山龍星 になる", async () => {
    const config = await loadConfig("config/videoforge.json");
    expect(config.speech.engine).toBe("voicevox");
    expect(config.speech.voices.narrator).toMatchObject({
      styleId: 13,
      characterName: "青山龍星",
    });
    expect(config.speech.intonation).toBe(1.2);
    expect(config.script.sentenceChars).toBe(40);
    const names = Object.values(config.speech.voices).map((v) => v.characterName);
    expect(speechCredits(config.speech.engine, names)).toEqual(["VOICEVOX:青山龍星"]);
  });

  it("設定に声がなくても、既定の声は同梱の設定と同じ", () => {
    expect(parseConfig({ sources: ["hn"] }).speech.voices).toEqual(
      parseConfig({
        sources: ["hn"],
        speech: { voices: { narrator: { styleId: 13, characterName: "青山龍星" } } },
      }).speech.voices,
    );
  });
});

describe("parseConfig", () => {
  it("既定値を補う", () => {
    const config = parseConfig({ sources: ["hn"] });
    expect(config.youtube.containsSyntheticMedia).toBe(false);
    expect(config.bgm).toEqual({ enabled: false, files: [] });
    expect(config.sfx).toEqual({ enabled: true, volume: 0.25, duck: 0.5 });
    expect(config.dedupe).toEqual({ publishedDays: 90, selectedDays: 3 });
    expect(config.formats).toEqual(["landscape", "shorts"]);
    expect(config.runsDir).toBe("runs");
  });

  it("効果音は設定で切れ、音量は 0〜1 に限る", () => {
    expect(parseConfig({ sources: ["hn"], sfx: { enabled: false } }).sfx.enabled).toBe(false);
    expect(() => parseConfig({ sources: ["hn"], sfx: { volume: 2 } })).toThrow();
  });

  it("書いた値が既定値より優先される", () => {
    const config = parseConfig({
      sources: ["rss"],
      dedupe: { publishedDays: 30 },
      youtube: { containsSyntheticMedia: true },
    });
    expect(config.dedupe).toEqual({ publishedDays: 30, selectedDays: 3 });
    expect(config.youtube.containsSyntheticMedia).toBe(true);
  });

  it("モデルの順番は、既定が Gemini 4 Hydrogen → Gemini 3.8 Flash → Claude Haiku 5.5 で、設定で変えられる", () => {
    expect(parseConfig({ sources: ["hn"] }).llm.modelOrder).toEqual([
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "claude-haiku-5-5",
    ]);
    const config = parseConfig({
      sources: ["hn"],
      llm: { modelOrder: ["gemini-3.1-flash-lite", "gemini-3.8-flash"] },
    });
    expect(config.llm.modelOrder).toEqual(["gemini-3.1-flash-lite", "gemini-3.8-flash"]);
  });

  it("段ごとのモデルの順は、既定では文を書く段だけが Claude Sonnet 5.5 を含み、設定で変えられる", () => {
    expect(parseConfig({ sources: ["hn"] }).llm.stageModelOrder).toEqual({
      write: ["gemini-4-hydrogen", "claude-sonnet-5-5", "gemini-3.8-flash", "claude-haiku-5-5"],
    });
    const custom = parseConfig({
      sources: ["hn"],
      llm: { stageModelOrder: { review: ["claude-haiku-5-5"] } },
    }).llm;
    expect(custom.stageModelOrder).toEqual({ review: ["claude-haiku-5-5"] });
    expect(() =>
      parseConfig({ sources: ["hn"], llm: { stageModelOrder: { write: ["gpt-x"] } } }),
    ).toThrow(/stageModelOrder/);
    expect(() =>
      parseConfig({ sources: ["hn"], llm: { stageModelOrder: { draw: ["gemini-a"] } } }),
    ).toThrow();
  });

  it("段ごとのモデルの設定は、既定では文を書く段の Gemini 4 Hydrogen だけ high・180 秒で、設定で上書きできる", () => {
    expect(parseConfig({ sources: ["hn"] }).llm.stageModels).toEqual({
      write: { "gemini-4-hydrogen": { thinkingLevel: "high", timeoutMs: 180_000 } },
    });
    const custom = parseConfig({
      sources: ["hn"],
      llm: { stageModels: { review: { "claude-haiku-5-5": { effort: "high" } } } },
    }).llm;
    expect(custom.stageModels).toEqual({ review: { "claude-haiku-5-5": { effort: "high" } } });
    expect(() =>
      parseConfig({
        sources: ["hn"],
        llm: { stageModels: { write: { "gemini-4-hydrogen": { thinking: "high" } } } },
      }),
    ).toThrow();
  });

  it("LLM の回数の上限・モデルごとの設定の既定と上書き。やり直しの設定は受け付けない", () => {
    const { llm } = parseConfig({ sources: ["hn"] });
    expect(llm.maxTotalMs).toBe(25 * 60_000);
    expect(llm.maxCallsPerRun).toBe(20);
    expect(llm.maxCallsPerModel).toBe(8);
    expect(llm.models["gemini-4-hydrogen"]).toEqual({ thinkingLevel: "low", timeoutMs: 90_000 });
    expect(llm.models["claude-haiku-5-5"]).toEqual({ effort: "medium" });
    expect(llm.models["claude-sonnet-5-5"]).toEqual({ effort: "medium" });
    const custom = parseConfig({
      sources: ["hn"],
      llm: {
        maxCallsPerRun: 5,
        models: { "gemini-3.8-flash": { timeoutMs: 30_000 } },
      },
    }).llm;
    expect(custom.maxTotalMs).toBe(25 * 60_000);
    expect(custom.maxCallsPerRun).toBe(5);
    expect(custom.models["gemini-3.8-flash"]).toEqual({ timeoutMs: 30_000 });
    expect(() => parseConfig({ sources: ["hn"], llm: { retry: { rounds: 2 } } })).toThrow();
  });

  it("モデルの順番が空・重複・提供元が不明ならエラー", () => {
    expect(() => parseConfig({ sources: ["hn"], llm: { modelOrder: [] } })).toThrow(
      /llm\.modelOrder/,
    );
    expect(() =>
      parseConfig({ sources: ["hn"], llm: { modelOrder: ["gemini-a", "gemini-a"] } }),
    ).toThrow(/llm\.modelOrder/);
    expect(() => parseConfig({ sources: ["hn"], llm: { modelOrder: ["gpt-x"] } })).toThrow(
      /llm\.modelOrder/,
    );
  });

  it("値が足りないとエラー", () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
    expect(() => parseConfig({ sources: [] })).toThrow(/sources/);
  });

  it("型が違うとエラーで、どの項目かが分かる", () => {
    expect(() => parseConfig({ sources: ["hn"], dedupe: { publishedDays: "90" } })).toThrow(
      /dedupe\.publishedDays/,
    );
    expect(() =>
      parseConfig({ sources: ["hn"], youtube: { containsSyntheticMedia: "no" } }),
    ).toThrow(/youtube\.containsSyntheticMedia/);
    expect(() => parseConfig({ sources: ["hn"], dedupe: { publishedDays: 0 } })).toThrow(
      ConfigError,
    );
  });

  it("知らない項目 (綴りの間違い) はエラー", () => {
    expect(() => parseConfig({ sources: ["hn"], dedup: {} })).toThrow(/dedup/);
  });

  it("BGM を有効にするには、ファイルが要る", () => {
    expect(() => parseConfig({ sources: ["hn"], bgm: { enabled: true } })).toThrow(/files/);
    expect(
      parseConfig({ sources: ["hn"], bgm: { enabled: true, files: ["a.mp3"] } }).bgm.enabled,
    ).toBe(true);
  });
});

describe("loadConfig", () => {
  it("リポジトリの設定ファイルが通る", async () => {
    const config = await loadConfig("config/videoforge.json");
    expect(config.dedupe.publishedDays).toBe(90);
    expect(config.youtube.containsSyntheticMedia).toBe(false);
    expect(config.bgm.enabled).toBe(false);
  });

  it("ファイルがない・JSON でないとき ConfigError", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vf-config-"));
    await expect(loadConfig(join(dir, "none.json"))).rejects.toThrow(ConfigError);
    const broken = join(dir, "broken.json");
    await writeFile(broken, "{");
    await expect(loadConfig(broken)).rejects.toThrow(/JSON/);
  });
});

describe("applyFormatsOverride", () => {
  const base = parseConfig({ sources: ["hn"] });

  it("未設定と空の文字列は、設定のまま", () => {
    expect(applyFormatsOverride(base, undefined)).toBe(base);
    expect(applyFormatsOverride(base, "")).toBe(base);
    expect(applyFormatsOverride(base, "  ")).toBe(base);
  });

  it("コンマ区切りで上書きし、重なりは 1 つにする", () => {
    expect(applyFormatsOverride(base, "landscape").formats).toEqual(["landscape"]);
    expect(applyFormatsOverride(base, "shorts, landscape").formats).toEqual([
      "shorts",
      "landscape",
    ]);
    expect(applyFormatsOverride(base, "shorts,shorts").formats).toEqual(["shorts"]);
  });

  it("知らない形式と空の要素はエラー", () => {
    expect(() => applyFormatsOverride(base, "landscape,square")).toThrow(ConfigError);
    expect(() => applyFormatsOverride(base, "landscape,")).toThrow(/VF_FORMATS/);
    expect(() => applyFormatsOverride(base, "Landscape")).toThrow(ConfigError);
  });
});

describe("Shorts の長さの設定", () => {
  it("既定は目標 50 秒・上限 58 秒・5 文字/秒で、目安は 250 字", () => {
    const { timeline } = parseConfig({ sources: ["hn"] });
    expect(timeline).toMatchObject({
      shortsTargetMs: 50_000,
      shortsMaxMs: 58_000,
      charsPerSecond: 5,
    });
    expect(shortsTargetChars(timeline)).toBe(250);
  });

  it("上限は、Shorts の長さの上限 (1 分) を超えられない", () => {
    expect(() =>
      parseConfig({
        sources: ["hn"],
        timeline: { shortsTargetMs: 50_000, shortsMaxMs: SHORTS_LIMIT_MS + 1 },
      }),
    ).toThrow();
    expect(
      parseConfig({ sources: ["hn"], timeline: { shortsMaxMs: SHORTS_LIMIT_MS } }).timeline
        .shortsMaxMs,
    ).toBe(SHORTS_LIMIT_MS);
  });

  it("設定で目標・上限・話す速さを変えられる", () => {
    const { timeline } = parseConfig({
      sources: ["hn"],
      timeline: { shortsTargetMs: 20_000, shortsMaxMs: 25_000, charsPerSecond: 6 },
    });
    expect(timeline.shortsTargetMs).toBe(20_000);
    expect(timeline.shortsMaxMs).toBe(25_000);
    expect(shortsTargetChars(timeline)).toBe(120);
  });

  it("目標が上限より長い設定は通らない", () => {
    expect(() =>
      parseConfig({ sources: ["hn"], timeline: { shortsTargetMs: 40_000, shortsMaxMs: 35_000 } }),
    ).toThrow();
  });

  it("同梱の設定は目標 50 秒・上限 58 秒", async () => {
    const config = await loadConfig("config/videoforge.json");
    expect(config.timeline.shortsTargetMs).toBe(50_000);
    expect(config.timeline.shortsMaxMs).toBe(58_000);
  });
});
