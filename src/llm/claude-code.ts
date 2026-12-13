import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { toClaudeJsonSchema } from "./claude.js";
import {
  CLAUDE_CODE_COMMAND,
  CLAUDE_CODE_INVALID_OUTPUT_RETRIES,
  CLAUDE_CODE_TIMEOUT_MS,
} from "./models.js";
import { describeJsonShape } from "./schema.js";
import { LlmError, type LlmClient, type LlmRequest } from "./types.js";

/** 子プロセスの実行の結果 */
export interface ProcessResult {
  stdout: string;
  stderr: string;
  /** 終了コード。シグナルで終わったときは null */
  code: number | null;
  /** 時間切れで止めたか */
  timedOut: boolean;
}

export interface ProcessOptions {
  /** 標準入力に渡す文字列。プロンプトは引数に載せない (プロセスの一覧に出ないように) */
  input: string;
  timeoutMs: number;
  env: Record<string, string>;
  cwd: string;
}

/** 子プロセスを動かす関数。テストで差し替える */
export type RunProcess = (
  command: string,
  args: readonly string[],
  options: ProcessOptions,
) => Promise<ProcessResult>;

/** 実際に子プロセスを動かす。コマンドが見つからないときは例外を投げる。 */
export const runProcess: RunProcess = (command, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code, timedOut });
    });
    // 子が先に終わると書き込みが失敗することがあるが、結果は close で受けるので、ここでは無視する
    child.stdin.on("error", () => {});
    child.stdin.end(options.input);
  });

export interface ClaudeCodeOptions {
  /** `--model` に渡す名前 (`sonnet`・`haiku` などの別名か、モデルの名前) */
  model: string;
  /** 出力が検証に落ちたとき、呼ぶ側が作り直させる回数。省くと `CLAUDE_CODE_INVALID_OUTPUT_RETRIES` */
  invalidOutputRetries?: number | undefined;
  /** 1 回の呼び出しを待つ上限 (ミリ秒) */
  timeoutMs?: number | undefined;
  /** 応答の入出力のトークン数を受け取る */
  onUsage?: ((usage: { inputTokens: number; outputTokens: number }) => void) | undefined;
  /** 親の環境変数。省くと `process.env` */
  env?: Record<string, string | undefined>;
  /** テストで差し替える */
  run?: RunProcess;
}

/**
 * 子プロセスに渡す環境変数。API キーなどの秘密は渡さない
 * (`ANTHROPIC_API_KEY` があると、手元の契約の認証ではなく API の課金に切り替わってしまう)。
 * `CLAUDE_` で始まる変数 (認証の設定) は残す。
 */
export function claudeCodeEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (/(KEY|TOKEN|SECRET|PASSWORD|REMOTE)/i.test(name) && !name.startsWith("CLAUDE_")) continue;
    out[name] = value;
  }
  return out;
}

/** `claude -p` の引数。プロンプトは含めない (標準入力で渡す)。 */
export function claudeCodeArgs(model: string, request: LlmRequest): string[] {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--model",
    model,
    "--no-session-persistence",
    // 組み込みのツールを全部使えなくする。台本は文章を返すだけで、ファイルも Web も触らない
    "--tools",
    "",
    "--disable-slash-commands",
    // ユーザー・プロジェクトの設定 (フック・MCP・メモ) を読ませない
    "--setting-sources",
    "",
    "--system-prompt",
    request.system,
  ];
  if (request.responseMode !== "json") {
    args.push("--json-schema", JSON.stringify(toClaudeJsonSchema(request.jsonSchema)));
  }
  return args;
}

interface ClaudeCodeResult {
  is_error?: unknown;
  subtype?: unknown;
  api_error_status?: unknown;
  result?: unknown;
  structured_output?: unknown;
  usage?: { input_tokens?: unknown; output_tokens?: unknown };
}

/**
 * 手元の `claude -p` (Claude Code。契約の認証を使う) を LLM として呼ぶ。手元の実行だけに使う。
 * 公式のドキュメント (CLI の参照・ヘッドレスの実行、https://code.claude.com/docs/en/cli-reference) と
 * `claude --help` で確かめた日: 2026-12-05。
 * - `--output-format json` は、最後に 1 つの JSON (`result`・`structured_output`・`usage`・`is_error`) を返す。
 *   `--json-schema` を付けると、検証を通った値が `structured_output` に入る。
 * - プロンプトは標準入力に渡す。メモの本文が引数 (プロセスの一覧) に出ないようにするため。
 * - 失敗の説明に、出力の本文は入れない (メモの本文を写すおそれがあるため)。
 * - 呼び出しの失敗 (通信・時間切れ) は、やり直さない。次のモデルへ回すのは呼ぶ側。
 * - 出力が検証に落ちたときは、呼ぶ側が誤りを添えて作り直させる (`invalidOutputRetries`。既定は 2 回)。
 */
export function createClaudeCodeClient(options: ClaudeCodeOptions): LlmClient {
  const run = options.run ?? runProcess;
  const timeoutMs = options.timeoutMs ?? CLAUDE_CODE_TIMEOUT_MS;
  const model = options.model;
  const label = `claude-code:${model}`;
  const env = claudeCodeEnv(options.env ?? process.env);
  return {
    id: "claude-code",
    model,
    invalidOutputRetries: options.invalidOutputRetries ?? CLAUDE_CODE_INVALID_OUTPUT_RETRIES,
    async generateJson(request: LlmRequest): Promise<string> {
      const jsonMode = request.responseMode === "json";
      const input = jsonMode
        ? `${request.prompt}\n\n${describeJsonShape(request.jsonSchema, request.jsonModeNotes)}`
        : request.prompt;
      let result: ProcessResult;
      try {
        // 作業のディレクトリは、プロジェクトの外 (CLAUDE.md などを読ませない)
        result = await run(CLAUDE_CODE_COMMAND, claudeCodeArgs(model, request), {
          input,
          timeoutMs,
          env,
          cwd: tmpdir(),
        });
      } catch {
        throw new LlmError(`${label}: claude コマンドを起動できませんでした`);
      }
      if (result.timedOut) throw new LlmError(`${label}: 時間切れになりました`);
      let parsed: ClaudeCodeResult;
      try {
        parsed = JSON.parse(result.stdout) as ClaudeCodeResult;
      } catch {
        throw new LlmError(`${label}: 出力が JSON ではありません (終了コード ${result.code})`);
      }
      const usage = parsed.usage;
      if (typeof usage?.input_tokens === "number" && typeof usage.output_tokens === "number") {
        options.onUsage?.({ inputTokens: usage.input_tokens, outputTokens: usage.output_tokens });
      }
      if (parsed.is_error === true || result.code !== 0) {
        const status =
          typeof parsed.api_error_status === "number" ? parsed.api_error_status : undefined;
        const kind = typeof parsed.subtype === "string" ? parsed.subtype : "error";
        throw new LlmError(
          `${label}: 失敗しました (${kind}${status === undefined ? "" : `、HTTP ${status}`}、終了コード ${result.code})`,
          {
            ...(status === undefined ? {} : { status }),
            ...(status === 429 ? { quota: "rate" as const } : {}),
          },
        );
      }
      if (parsed.structured_output !== undefined && parsed.structured_output !== null) {
        return JSON.stringify(parsed.structured_output);
      }
      if (typeof parsed.result === "string" && parsed.result.trim() !== "") return parsed.result;
      throw new LlmError(`${label}: 出力が空です`);
    },
  };
}
