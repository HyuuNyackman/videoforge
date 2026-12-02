import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { readManifest } from "../core/manifest.js";
import { runStages } from "../core/runner.js";
import { PronunciationReport } from "../speech/dictionary/index.js";
import { Script } from "../core/script-schema.js";
import { createScriptStage } from "./stage.js";
import {
  happyReplies,
  stagedClient,
  stagedFacts,
  stagedOutline,
  stagedScript,
  topic,
} from "./testing.js";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "vf-script-"));
  const runDir = join(dir, "run");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(runDir);
  await writeFile(join(runDir, "topic.json"), JSON.stringify(topic));
  const dictionaryPath = join(dir, "dict.json");
  await writeFile(dictionaryPath, JSON.stringify({ version: 1, entries: [] }));
  const config = parseConfig({ sources: ["rss"] });
  return { runDir, dictionaryPath, config };
}

describe("createScriptStage", () => {
  it("dry-run ではキーなしで fixture を返し、台本と段階の出力のファイルを書く", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const stage = createScriptStage({ env: {}, dictionaryPath });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: true, log: () => {} },
    });
    const script = Script.parse(JSON.parse(await readFile(join(runDir, "script.json"), "utf8")));
    expect(script.topicKey).toBe(topic.key);
    const report = PronunciationReport.parse(
      JSON.parse(await readFile(join(runDir, "pronunciation-report.json"), "utf8")),
    );
    expect(report.proposals).toEqual([{ surface: "Zod", reading: "ゾッド" }]);
    const check = JSON.parse(await readFile(join(runDir, "script.check.json"), "utf8"));
    expect(check).toMatchObject({ ok: true, client: "fixture" });
    for (const name of [
      "script.facts.json",
      "script.outline.json",
      "script.draft.json",
      "script.review.json",
    ]) {
      expect(JSON.parse(await readFile(join(runDir, name), "utf8"))).toEqual({
        skipped: "dry-run",
      });
    }
  });

  it("本番の実行ではクライアントを使い、辞書にない語を報告に書く", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const script = stagedScript(topic.key);
    script.sections[1]!.lines[0]!.text = "Vite の話もします。";
    const client = stagedClient("gemini", {
      ...happyReplies(topic.key),
      script: [JSON.stringify(script)],
      review: [JSON.stringify({ findings: [], script })],
    });
    const stage = createScriptStage({ env: {}, dictionaryPath, clients: [client] });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
    });
    const report = JSON.parse(await readFile(join(runDir, "pronunciation-report.json"), "utf8"));
    expect(report.unregistered).toContainEqual({ surface: "Vite", count: 1 });
    // 段階ごとの出力が、実行のディレクトリに残る
    const read = async (name: string) => JSON.parse(await readFile(join(runDir, name), "utf8"));
    expect(await read("script.facts.json")).toEqual(stagedFacts);
    expect(await read("script.outline.json")).toEqual(stagedOutline);
    expect(Script.parse(await read("script.draft.json")).sections).toHaveLength(6);
    expect(await read("script.review.json")).toMatchObject({ findings: [], applied: true });
    expect(await read("script.check.json")).toMatchObject({
      stageAttempts: { facts: 1, outline: 1, write: 1, review: 1 },
      attempts: 4,
      promptVersion: "script-5",
    });
  });

  it("成功したモデルと、呼んだ回数・やり直した回数を manifest に残す", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const replies = Object.values(happyReplies(topic.key)).map((r) => r[0]!);
    // 段階の順 (事実・構成・台本・見直し) に返す
    let n = 0;
    const fetch = async (url: string) => {
      n++;
      if (n === 1) return new Response("{}", { status: 503 });
      if (n === 2) return new Response("{}", { status: 400 });
      void url;
      const text = replies[n - 3]!;
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
        }),
      );
    };
    const stage = createScriptStage({
      env: { GEMINI_API_KEY: "k" },
      dictionaryPath,
      fetch,
      sleep: async () => {},
    });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
    });
    // 1 つ目のモデル: 503 → やり直して 400 → 次のモデルへ。事実が通ったモデルで、構成・台本・見直しも続ける
    const record = (await readManifest(runDir))?.stages.script;
    expect(record?.llm).toEqual({
      model: "gemini-3.8-flash",
      schemaForm: "schema",
      calls: 6,
      retries: 1,
    });
  });

  it("キーがなければ、本番の実行は分かる言葉で失敗する", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const stage = createScriptStage({ env: {}, dictionaryPath });
    await expect(
      runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow(/GEMINI_API_KEY/);
  });
});
