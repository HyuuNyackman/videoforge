import { describe, expect, it } from "vitest";
import {
  claudeCodeArgs,
  claudeCodeEnv,
  createClaudeCodeClient,
  type ProcessOptions,
  type ProcessResult,
  type RunProcess,
} from "./claude-code.js";
import { llmStageClientsFromEnv } from "./env.js";
import { LlmError, type LlmRequest } from "./types.js";

const SECRET = "ひみつのメモの本文";
const request: LlmRequest = {
  system: "システム",
  prompt: `材料: ${SECRET}`,
  jsonSchema: {
    type: "object",
    properties: { name: { type: "string" } },
    required: ["name"],
  },
  schemaName: "demo",
};

function fakeRun(result: Partial<ProcessResult> | Error) {
  const calls: { command: string; args: readonly string[]; options: ProcessOptions }[] = [];
  const run: RunProcess = async (command, args, options) => {
    calls.push({ command, args, options });
    if (result instanceof Error) throw result;
    return { stdout: "", stderr: "", code: 0, timedOut: false, ...result };
  };
  return { run, calls };
}

const ok = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    is_error: false,
    result: '{"name":"結果の文字列"}',
    structured_output: { name: "構造化の値" },
    usage: { input_tokens: 10, output_tokens: 5 },
    ...extra,
  });

describe("createClaudeCodeClient", () => {
  it("ツールなし・セッションを残さない指定で呼び、プロンプトは標準入力に渡す (引数には載せない)", async () => {
    const { run, calls } = fakeRun({ stdout: ok() });
    const client = createClaudeCodeClient({ model: "sonnet", run, env: {} });
    const text = await client.generateJson(request);
    expect(JSON.parse(text)).toEqual({ name: "構造化の値" });
    const call = calls[0]!;
    expect(call.command).toBe("claude");
    const args = [...call.args];
    expect(args).toEqual(
      expect.arrayContaining([
        "-p",
        "--output-format",
        "json",
        "--model",
        "sonnet",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--json-schema",
      ]),
    );
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
    const schema = JSON.parse(args[args.indexOf("--json-schema") + 1]!);
    expect(schema.additionalProperties).toBe(false);
    expect(call.options.input).toBe(request.prompt);
    expect(args.join("\n")).not.toContain(SECRET);
  });

  it("JSON モードでは --json-schema を付けず、形の説明をプロンプトに足す", async () => {
    const { run, calls } = fakeRun({ stdout: ok({ structured_output: undefined }) });
    const client = createClaudeCodeClient({ model: "haiku", run, env: {} });
    const text = await client.generateJson({ ...request, responseMode: "json" });
    expect(text).toBe('{"name":"結果の文字列"}');
    expect(calls[0]!.args).not.toContain("--json-schema");
    expect(calls[0]!.options.input).toContain("出力の形");
  });

  it("使用量を渡す", async () => {
    const { run } = fakeRun({ stdout: ok() });
    const seen: unknown[] = [];
    const client = createClaudeCodeClient({
      model: "sonnet",
      run,
      env: {},
      onUsage: (usage) => seen.push(usage),
    });
    await client.generateJson(request);
    expect(seen).toEqual([{ inputTokens: 10, outputTokens: 5 }]);
  });

  it("失敗は LlmError にし、メッセージに本文 (出力・入力) を入れない", async () => {
    const cases: Partial<ProcessResult>[] = [
      { stdout: JSON.stringify({ is_error: true, subtype: "error", result: SECRET }), code: 1 },
      { stdout: `${SECRET} not json`, stderr: SECRET, code: 1 },
      { timedOut: true },
      { stdout: JSON.stringify({ is_error: false, result: "  " }) },
    ];
    for (const result of cases) {
      const { run } = fakeRun(result);
      const client = createClaudeCodeClient({ model: "sonnet", run, env: {} });
      const error = await client.generateJson(request).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmError);
      expect((error as Error).message).not.toContain(SECRET);
    }
    const missing = fakeRun(new Error(`spawn ${SECRET}`));
    const error = await createClaudeCodeClient({ model: "sonnet", run: missing.run, env: {} })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as Error).message).not.toContain(SECRET);
  });

  it("429 は上限として扱う", async () => {
    const { run } = fakeRun({
      stdout: JSON.stringify({ is_error: true, api_error_status: 429 }),
      code: 1,
    });
    const error = await createClaudeCodeClient({ model: "sonnet", run, env: {} })
      .generateJson(request)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 429, quota: "rate" });
  });

  it("子プロセスの環境変数から、秘密を外す (認証の設定は残す)", async () => {
    expect(
      claudeCodeEnv({
        PATH: "/bin",
        HOME: "/home/u",
        ANTHROPIC_API_KEY: "x",
        GEMINI_API_KEY: "x",
        GITHUB_TOKEN: "x",
        VF_INBOX_KEY: "x",
        STATE_REMOTE: "https://x:y@example.com/r.git",
        CLAUDE_CODE_OAUTH_TOKEN: "keep",
      }),
    ).toEqual({ PATH: "/bin", HOME: "/home/u", CLAUDE_CODE_OAUTH_TOKEN: "keep" });
  });

  it("引数は、スキーマがなくても system を渡す", () => {
    const args = claudeCodeArgs("haiku", { ...request, responseMode: "json" });
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("システム");
  });
});

describe("llmStageClientsFromEnv (claude-code)", () => {
  it("段ごとに claude-code のクライアントだけを作り、API のキーがあっても使わない", async () => {
    const { run, calls } = fakeRun({ stdout: ok() });
    const clients = llmStageClientsFromEnv(
      { GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" },
      { provider: "claude-code", claudeCodeRun: run },
    );
    const all = [...clients.default, ...Object.values(clients.stages).flat()];
    expect(all.every((client) => client.id === "claude-code")).toBe(true);
    expect(clients.stages.write?.map((c) => c.model)).toEqual(["sonnet"]);
    expect(clients.stages.select?.map((c) => c.model)).toEqual(["sonnet"]);
    expect(clients.stages.outline?.map((c) => c.model)).toEqual(["sonnet"]);
    expect(clients.stages.review?.map((c) => c.model)).toEqual(["haiku"]);
    expect(clients.stages.write?.[0]?.invalidOutputRetries).toBe(2);
    await clients.stages.write![0]!.generateJson(request);
    // 子プロセスには API のキーを渡さない
    expect(calls[0]!.options.env).not.toHaveProperty("ANTHROPIC_API_KEY");
  });

  it("設定の claudeCodeModels で、段ごとのモデルを変えられる", () => {
    const clients = llmStageClientsFromEnv(
      {},
      {
        provider: "claude-code",
        settings: { claudeCodeModels: { outline: "opus", review: "sonnet" } },
      },
    );
    expect(clients.stages.outline?.map((c) => c.model)).toEqual(["opus"]);
    expect(clients.stages.review?.map((c) => c.model)).toEqual(["sonnet"]);
    expect(clients.stages.facts?.map((c) => c.model)).toEqual(["sonnet"]);
  });

  it("設定の claudeCodeRetries で、作り直しの回数を変えられる", () => {
    const clients = llmStageClientsFromEnv(
      {},
      { provider: "claude-code", settings: { claudeCodeRetries: 0 } },
    );
    expect(clients.stages.write?.[0]?.invalidOutputRetries).toBe(0);
  });

  it("GitHub Actions では作れない", () => {
    expect(() =>
      llmStageClientsFromEnv({ GITHUB_ACTIONS: "true" }, { provider: "claude-code" }),
    ).toThrow(/手元の実行だけ/);
  });
});
