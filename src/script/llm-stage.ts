import {
  LlmError,
  QUOTA_EXHAUSTED_ERROR_KIND,
  QUOTA_EXHAUSTED_MESSAGE,
  type LlmClient,
  type LlmRequest,
} from "../llm/index.js";

/** 同じモデルに作り直させた記録。理由には、出力やメモ・記事の本文を入れない */
export interface RetryRecord {
  /** 段 (ログの名前。`script:outline` など) */
  stage: string;
  /** `クライアント:モデル` */
  model: string;
  /** 検査の誤り (どの項目が・何が違うか)。本文は伏せてある */
  reasons: string[];
}

export class ScriptGenerationError extends Error {
  override name = "ScriptGenerationError";
  /** 失敗するまでに LLM を呼んだ回数 (段階の失敗のとき) */
  attempts = 0;
  /** 失敗するまでに作り直させた記録 */
  retries: RetryRecord[] = [];
}

/** 作り直しに添える誤りの数と、1 件の長さの上限 */
const RETRY_PROBLEM_LIMIT = 5;
const RETRY_PROBLEM_MAX_CHARS = 240;

/**
 * 検査の誤りを、作り直しに添えられる形にする。引用 (「…」・『…』・"…") の中身は、
 * 材料の本文の写しかもしれないので伏せ、長さも切る。項目の場所 (`sections.5.points`) と
 * 何が違うか (「配列は 6 個以下」など) は残る。
 */
export function sanitizeProblems(problems: readonly string[]): string[] {
  return problems.slice(0, RETRY_PROBLEM_LIMIT).map((problem) => {
    const text = problem
      .replace(/「[^」]*」/g, "「…」")
      .replace(/『[^』]*』/g, "『…』")
      .replace(/"[^"\n]*"/g, '"…"')
      .replace(/\s+/g, " ")
      .trim();
    return text.length > RETRY_PROBLEM_MAX_CHARS
      ? `${text.slice(0, RETRY_PROBLEM_MAX_CHARS)}…`
      : text;
  });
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
  /** 同じモデルに作り直させた記録 */
  retries: RetryRecord[];
}

/**
 * LLM に 1 つの段階を任せる。クライアントを順に 1 回ずつ試し、通信の失敗か、出力が検証に落ちたら、
 * 次のクライアントへ回す。検証に落ちた問題は、次のクライアントへ伝える。
 * ただし、`invalidOutputRetries` を宣言したクライアント (手元の `claude -p`) は、出力が検証に落ちたとき、
 * その回数だけ、同じモデルに誤り (本文は伏せる) を添えて作り直させる。通信の失敗は作り直さない。
 * 全部だめなら、使い切りだけが理由なら `QuotaExhaustedError`、そうでなければ `ScriptGenerationError`。
 */
export async function runLlmStage<T>(options: LlmStageOptions<T>): Promise<LlmStageResult<T>> {
  const { clients, what, logName } = options;
  const log = options.log ?? (() => {});
  const failures: string[] = [];
  /** 1 日の無料枠を使い切って、使えなかったモデル */
  const exhausted = new Set<string>();
  let attempts = 0;
  const retries: RetryRecord[] = [];
  /** 直前のクライアントの出力が検証に落ちた問題 */
  let problems: string[] | undefined;

  for (const [clientIndex, client] of clients.entries()) {
    const label = `${client.id}:${client.model}`;
    let retriesLeft = client.invalidOutputRetries ?? 0;
    // 作り直せるクライアントは、誤りを添える・記録する・失敗の文に出すとき、引用を伏せる
    const safe = (list: string[]): string[] =>
      client.invalidOutputRetries ? sanitizeProblems(list) : list;
    for (;;) {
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
        break;
      }
      const result = options.validate(text);
      if (result.ok) return { value: result.value, clientIndex, client, attempts, retries };
      problems = safe(result.problems);
      log(`${logName}: ${label} の出力が通りませんでした: ${problems[0]}`);
      if (retriesLeft > 0) {
        retriesLeft--;
        retries.push({ stage: logName, model: label, reasons: problems });
        log(`${logName}: ${label} に誤りを添えて作り直させます (${problems.length} 件)`);
        continue;
      }
      failures.push(`${label}: ${problems.slice(0, 3).join(" / ")}`);
      break;
    }
  }
  const models = new Set(clients.map((c) => `${c.id}:${c.model}`));
  if (models.size > 0 && exhausted.size === models.size) {
    const error = new QuotaExhaustedError(
      `${QUOTA_EXHAUSTED_MESSAGE} (使い切り: ${[...exhausted].join("、")})\n${failures.join("\n")}`,
    );
    error.attempts = attempts;
    error.retries = retries;
    throw error;
  }
  const error = new ScriptGenerationError(
    `${what}を作れませんでした (${models.size} 個のモデルがすべて失敗しました)\n${failures.join("\n")}`,
  );
  error.attempts = attempts;
  error.retries = retries;
  throw error;
}

/** JSON の文字列を読む。読めなければ検証の失敗として返す。 */
export function parseJsonText(text: string): Validation<unknown> {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, problems: ["出力が JSON ではありません"] };
  }
}
