import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { StageDefinition } from "../core/runner.js";
import { Script } from "../core/script-schema.js";
import { Topic } from "../core/types.js";
import { PublishError } from "./errors.js";
import { buildInsertBody, buildPublishPlan } from "./metadata.js";
import { DRY_RUN_LANDSCAPE_ID } from "./upload.js";

export const PLAN_TOPIC_FILE = "topic.json";
export const PLAN_SCRIPT_FILE = "script.json";
export const PLAN_CREDITS_FILE = "credits.json";
export const PLAN_FILE = "publish.json";

async function readJson(runDir: string, name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(runDir, name), "utf8"));
  } catch (error) {
    throw new PublishError("invalid-input", `${name} を読めません`, { cause: error });
  }
}

/**
 * `plan` の段階: 台本・題材・クレジットから `publish.json` を書く。
 * 投稿の段階で初めて入力の誤り (長すぎるタイトルなど) に気づかないよう、
 * ここで形式ごとの送る本体も組み立てて確かめる。
 */
export function createPlanStage(): StageDefinition {
  return {
    name: "plan",
    inputs: [PLAN_TOPIC_FILE, PLAN_SCRIPT_FILE, PLAN_CREDITS_FILE],
    outputs: [PLAN_FILE],
    run: async (ctx) => {
      const topic = Topic.parse(await readJson(ctx.runDir, PLAN_TOPIC_FILE));
      const script = Script.parse(await readJson(ctx.runDir, PLAN_SCRIPT_FILE));
      const credits = z
        .array(z.string().min(1))
        .parse(await readJson(ctx.runDir, PLAN_CREDITS_FILE));
      const plan = buildPublishPlan({ script, topic, credits });
      for (const format of ctx.config.formats) {
        buildInsertBody({
          plan,
          format,
          containsSyntheticMedia: ctx.config.youtube.containsSyntheticMedia,
          landscapeVideoId: DRY_RUN_LANDSCAPE_ID,
        });
      }
      await writeFile(join(ctx.runDir, PLAN_FILE), `${JSON.stringify(plan, null, 2)}\n`);
      ctx.log(`plan: ${PLAN_FILE} を書きました (${plan.topicKey})`);
    },
  };
}
