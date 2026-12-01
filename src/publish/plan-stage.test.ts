import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../core/config.js";
import { fixtureScript } from "../script/fixture.js";
import { topic } from "../script/testing.js";
import { PublishPlan } from "./metadata.js";
import { createPlanStage } from "./plan-stage.js";

async function setup() {
  const runDir = await mkdtemp(join(tmpdir(), "vf-plan-"));
  const script = fixtureScript(topic.key);
  await writeFile(join(runDir, "topic.json"), JSON.stringify(topic));
  await writeFile(join(runDir, "script.json"), JSON.stringify(script));
  await writeFile(join(runDir, "credits.json"), JSON.stringify(["VOICEVOX:ずんだもん"]));
  return runDir;
}

const ctx = (runDir: string) => ({
  runId: "r1",
  runDir,
  config: parseConfig({ sources: ["hn"] }),
  dryRun: false,
  log: () => {},
});

describe("plan の段階", () => {
  it("台本・題材・クレジットから publish.json を書く", async () => {
    const runDir = await setup();
    await createPlanStage().run(ctx(runDir));
    const plan = PublishPlan.parse(
      JSON.parse(await readFile(join(runDir, "publish.json"), "utf8")),
    );
    expect(plan.topicKey).toBe(topic.key);
    // YouTube のタイトルは、題材の元の題でなく台本の題
    const { metadata } = fixtureScript(topic.key);
    expect(plan.titles).toEqual({ landscape: metadata.title, shorts: metadata.shortsTitle });
    expect(plan.titles.landscape).not.toBe(topic.title);
    expect(plan.sources).toEqual([{ title: topic.title, url: topic.url }]);
    expect(plan.credits).toEqual(["VOICEVOX:ずんだもん"]);
  });

  it("入力のファイルがなければ、読めない旨で失敗する", async () => {
    const runDir = await setup();
    await rm(join(runDir, "credits.json"));
    await expect(createPlanStage().run(ctx(runDir))).rejects.toThrow("credits.json を読めません");
  });
});
