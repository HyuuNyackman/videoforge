import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { runStages } from "../core/runner.js";
import { loadRenderInput } from "../render/input.js";
import { fixtureScript } from "../script/fixture.js";
import { topic } from "../script/testing.js";
import { mockEngine } from "../speech/testing.js";
import { createSynthStage, DRY_RUN_LINE_MS } from "./stage.js";

async function setup(configExtra: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "vf-synth-"));
  const runDir = join(dir, "run");
  await mkdir(runDir);
  await writeFile(join(runDir, "topic.json"), JSON.stringify(topic));
  await writeFile(join(runDir, "script.json"), JSON.stringify(fixtureScript(topic.key)));
  const dictionaryPath = join(dir, "dict.json");
  await writeFile(
    dictionaryPath,
    JSON.stringify({
      version: 1,
      entries: [{ surface: "Zod", reading: "ゾッド", accentType: 1 }],
    }),
  );
  // モックのエンジンにあるスタイルの ID (1) を使う
  const speech = { voices: { narrator: { styleId: 1, characterName: "ずんだもん" } } };
  const config = parseConfig({ sources: ["rss"], speech, ...configExtra });
  return { runDir, dictionaryPath, config };
}

describe("createSynthStage", () => {
  it("dry-run はエンジンなしで、決まった長さの無音からタイムラインを作る", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const fetchMock: typeof fetch = async () => {
      throw new Error("dry-run で通信してはいけません");
    };
    await runStages({
      stages: [createSynthStage({ dictionaryPath, fetch: fetchMock })],
      from: "synth",
      to: "synth",
      ctx: { runId: "r", runDir, config, dryRun: true, log: () => {} },
    });
    const input = await loadRenderInput(join(runDir, "render-input"));
    // 本編 5 セリフ + 間 (節の間 3 回、同じ節の中 1 回)
    expect(input.landscape.durationMs).toBe(5 * DRY_RUN_LINE_MS + 3 * 600 + 250);
    expect(input.shorts?.segments.map((s) => s.id)).toEqual([
      "shorts-hook",
      "s3",
      "s4",
      "shorts-outro",
    ]);
    expect(input.topic.title).toBe(fixtureScript(topic.key).metadata.title);
    const credits = JSON.parse(await readFile(join(runDir, "credits.json"), "utf8"));
    expect(credits).toEqual(["VOICEVOX:ずんだもん"]);
  });

  it("本番はエンジンで合成し、使う WAV だけを audio/ に置く", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const engine = mockEngine({ wavMs: 1500 });
    const log: string[] = [];
    await runStages({
      stages: [createSynthStage({ dictionaryPath, fetch: engine.fetch })],
      from: "synth",
      to: "synth",
      ctx: { runId: "r", runDir, config, dryRun: false, log: (m) => log.push(m) },
    });
    const input = await loadRenderInput(join(runDir, "render-input"));
    expect(input.landscape.durationMs).toBe(5 * 1500 + 3 * 600 + 250);
    const files = (await readdir(join(runDir, "render-input", "audio"))).sort();
    expect(files).toEqual(
      ["s1-l1", "s2-l1", "s2-l2", "s3-l1", "s4-l1", "sh-hook", "sh-outro"].map((id) => `${id}.wav`),
    );
    // 辞書の語は入れて、戻している
    expect(
      engine.calls.some((c) => c.url.pathname === "/user_dict_word" && c.method === "POST"),
    ).toBe(true);
    expect(engine.surfaces()).toEqual([]);
  });

  it("エンジンが動いていないときは起動を促すエラーにする", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const down: typeof fetch = async () => {
      throw new Error("ECONNREFUSED");
    };
    await expect(
      runStages({
        stages: [createSynthStage({ dictionaryPath, fetch: down })],
        from: "synth",
        to: "synth",
        ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow("エンジンを起動");
  });

  it("設定にない話し手・エンジンにないスタイルはエラー", async () => {
    const a = await setup({ speech: { voices: { other: { styleId: 1, characterName: "x" } } } });
    await expect(
      runStages({
        stages: [createSynthStage({ dictionaryPath: a.dictionaryPath, fetch: mockEngine().fetch })],
        from: "synth",
        to: "synth",
        ctx: { runId: "r", runDir: a.runDir, config: a.config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow("narrator");
    const b = await setup({
      speech: { voices: { narrator: { styleId: 99, characterName: "x" } } },
    });
    await expect(
      runStages({
        stages: [createSynthStage({ dictionaryPath: b.dictionaryPath, fetch: mockEngine().fetch })],
        from: "synth",
        to: "synth",
        ctx: { runId: "r", runDir: b.runDir, config: b.config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow("99");
  });

  it("formats に shorts がなければ hook・outro を合成せず Shorts も作らない", async () => {
    const { runDir, dictionaryPath, config } = await setup({ formats: ["landscape"] });
    const engine = mockEngine();
    await runStages({
      stages: [createSynthStage({ dictionaryPath, fetch: engine.fetch })],
      from: "synth",
      to: "synth",
      ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
    });
    const input = await loadRenderInput(join(runDir, "render-input"));
    expect(input.shorts).toBeUndefined();
    expect(engine.calls.filter((c) => c.url.pathname === "/synthesis")).toHaveLength(5);
  });

  it("Shorts の作った・作らなかった・頼まれなかったを shorts-status.json に残す", async () => {
    const read = async (runDir: string) =>
      JSON.parse(await readFile(join(runDir, "shorts-status.json"), "utf8"));
    const synth = async (configExtra: Record<string, unknown>) => {
      const { runDir, dictionaryPath, config } = await setup(configExtra);
      await runStages({
        stages: [createSynthStage({ dictionaryPath, fetch: mockEngine().fetch })],
        from: "synth",
        to: "synth",
        ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
      });
      return runDir;
    };
    expect(await read(await synth({}))).toMatchObject({ status: "made" });
    expect(await read(await synth({ formats: ["landscape"] }))).toMatchObject({
      status: "not-requested",
    });
    // 上限を極端に小さくして、Shorts が収まらない日にする
    const tooLong = await read(await synth({ timeline: { shortsTargetMs: 1, shortsMaxMs: 1 } }));
    expect(tooLong.status).toBe("skipped");
    expect(tooLong.reason).toContain("収まらず");
  });
});
