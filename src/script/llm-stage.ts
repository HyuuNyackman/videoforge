import {
  LlmError,
  QUOTA_EXHAUSTED_ERROR_KIND,
  QUOTA_EXHAUSTED_MESSAGE,
  type LlmClient,
  type LlmRequest,
} from "../llm/index.js";

export class ScriptGenerationError extends Error {
  override name = "ScriptGenerationError";
  /** 失敗するまでに LLM を呼んだ回数 (段階の失敗のとき) */
  attempts = 0;
}

/** すべてのモデルが 1 日の無料枠を使い切ったとき。通知には `errorKind` を渡す */
export class QuotaExhaustedError extends ScriptGenerationError {
  override name = "QuotaExhaustedError";
  readonly errorKind = QUOTA_EXHAUSTED_ERROR_KIND;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; problems: string[] };

export interface LlmStageOptions<T> {
  /** 使う順。前のものが失敗したら次へ回す */
  clients: readonly LlmClient[];
  /** 失敗の説明に出す、作るものの名前 (「台本」「事実の一覧」など) */
  what: string;
  /** ログの前に付ける名前 */
  logName: string;
  /** 呼び出しの内容。作り直しのときは、前の出力の問題を受け取る */
  request: (problems: readonly string[] | undefined) => LlmRequest;
  /** 出力 (文字列) を検証する。通らなければ問題の一覧を返す */
  validate: (text: string) => Validation<T>;
  log?: ((message: string) => void) | undefined;
}

export interface LlmStageResult<T> {
  value: T;
  /** 成功したクライアントの、`clients` の中の位置 */
  clientIndex: number;
  client: LlmClient;
  /** この段階で LLM を呼んだ回数 */
  attempts: number;
}

/**
 * LLM に 1 つの段階を任せる。クライアントを順に 1 回ずつ試し、通信の失敗か、出力が検証に落ちたら、
 * 次のクライアントへ回す (同じクライアントでは作り直さない)。検証に落ちた問題は、次のクライアントへ伝える。
 * 全部だめなら、使い切りだけが理由なら `QuotaExhaustedError`、そうでなければ `ScriptGenerationError`。
 */
export async function runLlmStage<T>(options: LlmStageOptions<T>): Promise<LlmStageResult<T>> {
  const { clients, what, logName } = options;
  const log = options.log ?? (() => {});
  const failures: string[] = [];
  /** 1 日の無料枠を使い切って、使えなかったモデル */
  const exhausted = new Set<string>();
  let attempts = 0;
  /** 直前のクライアントの出力が検証に落ちた問題 */
  let problems: string[] | undefined;

  for (const [clientIndex, client] of clients.entries()) {
    const label = `${client.id}:${client.model}`;
    let text: string;
    try {
      text = await client.generateJson(options.request(problems));
      attempts++;
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      // 回数の上限や使い切りで API を呼ばなかったものは、呼んだ回数に数えない
      if (error.quota === "exhausted") exhausted.add(label);
      else attempts++;
      log(`${logName}: ${label} の呼び出しに失敗しました: ${error.message}`);
      failures.push(`${label}: ${error.message}`);
      continue;
    }
    const result = options.validate(text);
    if (result.ok) return { value: result.value, clientIndex, client, attempts };
    problems = result.problems;
    log(`${logName}: ${label} の出力が通りませんでした: ${problems[0]}`);
    failures.push(`${label}: ${problems.slice(0, 3).join(" / ")}`);
  }
  const models = new Set(clients.map((c) => `${c.id}:${c.model}`));
  if (models.size > 0 && exhausted.size === models.size) {
    const error = new QuotaExhaustedError(
      `${QUOTA_EXHAUSTED_MESSAGE} (使い切り: ${[...exhausted].join("、")})\n${failures.join("\n")}`,
    );
    error.attempts = attempts;
    throw error;
  }
  const error = new ScriptGenerationError(
    `${what}を作れませんでした (${models.size} 個のモデルがすべて失敗しました)\n${failures.join("\n")}`,
  );
  error.attempts = attempts;
  throw error;
}

/** 成功したクライアントを先頭にして並べ替える。次の段階は、そこから始める (落ちたモデルを呼び直さない) */
export function startFrom(clients: readonly LlmClient[], index: number): LlmClient[] {
  return [...clients.slice(index), ...clients.slice(0, index)];
}

/** JSON の文字列を読む。読めなければ検証の失敗として返す。 */
export function parseJsonText(text: string): Validation<unknown> {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, problems: ["出力が JSON ではありません"] };
  }
}
