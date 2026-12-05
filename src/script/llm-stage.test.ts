import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createClaudeCodeClient, type RunProcess } from "../llm/claude-code.js";
import { llmStageClientsFromEnv } from "../llm/env.js";
import { LlmError, type LlmClient, type LlmRequest } from "../llm/index.js";
import {
  ScriptGenerationError,
  parseJsonText,
  runLlmStage,
  sanitizeProblems,
  type Validation,
} from "./llm-stage.js";
import { mockClient } from "./testing.js";

const MEMO = "メモにだけ書いた秘密の本文";
const Out = z.object({ points: z.array(z.string()).max(2) });

const output = (points: string[]) =>
  JSON.stringify({ is_error: false, structured_output: { points }, usage: {} });

/** 子プロセスをモックし、標準入力 (プロンプト) を記録する。返答は順に使う */
function fakeProcess(stdouts: string[]) {
  const inputs: string[] = [];
  const run: RunProcess = async (_c, _a, options) => {
    inputs.push(options.input);
    return { stdout: stdouts[inputs.length - 1] ?? "", stderr: "", code: 0, timedOut: false };
  };
  return { run, inputs };
}

function stageOptions(clients: LlmClient[], extra: string[] = []) {
  return {
    clients,
    what: "構成",
    logName: "script:outline",
    request: (problems: readonly string[] | undefined): LlmRequest => ({
      system: "s",
      prompt: `材料: ${MEMO}\n${(problems ?? []).join("\n")}`,
      jsonSchema: {},
      schemaName: "outline",
    }),
    validate: (text: string): Validation<z.infer<typeof Out>> => {
      const json = parseJsonText(text);
      if (!json.ok) return json;
      const parsed = Out.safeParse(json.value);
      if (!parsed.success) {
        return {
          ok: false,
          problems: [
            ...parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
            ...extra,
          ],
        };
      }
      return { ok: true, value: parsed.data };
    },
  };
}

describe("runLlmStage (claude-code の作り直し)", () => {
  it("項目数の超過で落ちた出力が、誤りを添えた 2 回目で通れば、成功する", async () => {
    const { run, inputs } = fakeProcess([output(["a", "b", "c"]), output(["a", "b"])]);
    const client = createClaudeCodeClient({ model: "sonnet", run, env: {} });
    const result = await runLlmStage(stageOptions([client]));
    expect(result.value.points).toEqual(["a", "b"]);
    expect(result.attempts).toBe(2);
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).not.toContain("前回");
    expect(result.retries).toHaveLength(1);
    expect(result.retries[0]).toMatchObject({
      stage: "script:outline",
      model: "claude-code:sonnet",
    });
    expect(result.retries[0]!.reasons[0]).toContain("points");
    // 作り直しの依頼には、誤りの場所が入る
    expect(inputs[1]).toContain("points");
  });

  it("作り直しに添える誤りと記録に、引用した本文を含めない", async () => {
    const { run, inputs } = fakeProcess([output(["a", "b", "c"]), output(["a"])]);
    const client = createClaudeCodeClient({ model: "sonnet", run, env: {} });
    const leaked = `本文と 30 字以上同じ文字列が続いています (「${MEMO}」)`;
    const result = await runLlmStage(stageOptions([client], [leaked]));
    const reasons = result.retries.flatMap((r) => r.reasons).join("\n");
    expect(reasons).not.toContain(MEMO);
    expect(reasons).toContain("「…」");
    // 1 回目の依頼の材料 (MEMO) は元から渡すもの。誤りの部分 (作り直しの追記) には本文を足さない
    expect(inputs[1]!.split("\n").slice(1).join("\n")).not.toContain(MEMO);
  });

  it("最後の作り直しも落ちたら失敗し、誤りの理由が出る (本文は出ない)", async () => {
    const { run, inputs } = fakeProcess([output(["a", "b", "c"]), output(["a", "b", "c", "d"])]);
    const client = createClaudeCodeClient({
      model: "sonnet",
      run,
      env: {},
      invalidOutputRetries: 1,
    });
    const error = await runLlmStage(stageOptions([client], [`写しです (「${MEMO}」)`])).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ScriptGenerationError);
    const e = error as ScriptGenerationError;
    expect(inputs).toHaveLength(2);
    expect(e.attempts).toBe(2);
    expect(e.retries).toHaveLength(1);
    expect(e.message).toContain("points");
    expect(e.message).not.toContain(MEMO);
  });

  it("既定では 2 回まで作り直す (合計 3 回)。3 回目で通れば成功する", async () => {
    const { run, inputs } = fakeProcess([
      output(["a", "b", "c"]),
      output(["a", "b", "c"]),
      output(["a"]),
    ]);
    const client = createClaudeCodeClient({ model: "sonnet", run, env: {} });
    const result = await runLlmStage(stageOptions([client]));
    expect(inputs).toHaveLength(3);
    expect(result.attempts).toBe(3);
    expect(result.retries).toHaveLength(2);
  });

  it("3 回とも落ちたら失敗する。設定で回数を 1 にすると、2 回で止まる", async () => {
    const three = fakeProcess(Array.from({ length: 4 }, () => output(["a", "b", "c"])));
    const client = createClaudeCodeClient({ model: "sonnet", run: three.run, env: {} });
    await expect(runLlmStage(stageOptions([client]))).rejects.toThrow(ScriptGenerationError);
    expect(three.inputs).toHaveLength(3);

    const one = fakeProcess(Array.from({ length: 4 }, () => output(["a", "b", "c"])));
    const limited = createClaudeCodeClient({
      model: "sonnet",
      run: one.run,
      env: {},
      invalidOutputRetries: 1,
    });
    await expect(runLlmStage(stageOptions([limited]))).rejects.toThrow(ScriptGenerationError);
    expect(one.inputs).toHaveLength(2);
  });

  it("通信の失敗は作り直さない", async () => {
    const client = mockClient("claude-code", [new LlmError("失敗")]);
    const withRetry = Object.assign(client, { invalidOutputRetries: 1 });
    await expect(runLlmStage(stageOptions([withRetry]))).rejects.toThrow(ScriptGenerationError);
    expect(client.calls).toBe(1);
  });

  it("作り直しを宣言しないクライアント (Gemini・Claude API) は、今までどおり 1 回だけ", async () => {
    const client = mockClient("gemini", [output(["a", "b", "c"])]);
    const next = mockClient("claude", [JSON.stringify({ points: ["a"] })]);
    const result = await runLlmStage(stageOptions([client, next]));
    expect(client.calls).toBe(1);
    expect(result.clientIndex).toBe(1);
    expect(result.retries).toEqual([]);
  });

  it("モデルごとの回数の上限は、claude-code には当てない (同じモデルを複数の段と作り直しで使う)", async () => {
    const { run } = fakeProcess(Array.from({ length: 12 }, () => output(["a"])));
    const clients = llmStageClientsFromEnv(
      {},
      { provider: "claude-code", claudeCodeRun: run, settings: { maxCallsPerModel: 2 } },
    );
    const client = clients.stages.write![0]!;
    const request = stageOptions([client]).request(undefined);
    for (let i = 0; i < 5; i++) await expect(client.generateJson(request)).resolves.toBeTruthy();
  });
});

describe("sanitizeProblems", () => {
  it("引用の中身を伏せ、長さと件数を切る", () => {
    const out = sanitizeProblems([
      'a: 「秘密」と『本文』と"quote"',
      "b".repeat(300),
      "3",
      "4",
      "5",
      "6",
    ]);
    expect(out).toHaveLength(5);
    expect(out[0]).toBe('a: 「…」と『…』と"…"');
    expect(out[1]!.length).toBeLessThanOrEqual(241);
  });
});
