import type { ModelSettings } from "./types.js";

// モデル名と API の場所。公式のドキュメント (AI Studio のモデルの一覧) で確かめた日: 2026-12-01。
// - Gemini: 次の 3 つを使う。どれも安定版で、構造化出力に対応している。
//   Gemini 4 のうち無料枠があるのは Hydrogen だけ (Neon・Carbon・Argon は無料枠なし)。
//   Hydrogen は、コンテキストが 1M トークン、1 回の出力の上限が 65,536 トークン。thinking の
//   既定は high (`minimal` は使えない) で、思考の分も出力の上限に入る。
//   無料枠の入力は Google の製品の改善に使われるので、公開の情報だけを入れる。
//   無料枠は持ち主が AI Studio で確かめた値 (確かめた日: 2026-12-01)。回数はモデルごとに別に数えられる。
//
//   | モデル                | API のモデル名          | RPM | TPM  | RPD |
//   | --------------------- | ----------------------- | --- | ---- | --- |
//   | Gemini 4 Hydrogen     | `gemini-4-hydrogen`     | 5   | 250K | 20  |
//   | Gemini 3.8 Flash      | `gemini-3.8-flash`      | 5   | 250K | 20  |
//   | Gemini 3.1 Flash Lite | `gemini-3.1-flash-lite` | 15  | 250K | 500 |
//
//   `gemini-2.5-flash` は 2026-12-01 から別のモデルへ自動で回されるので使わない。
//   `gemini-3.1-flash-lite-preview` は停止済みなので使わない。
// - thinking の水準 (公式の thinking のページ、確かめた日: 2026-12-01): Hydrogen は `low`・`medium`・
//   `high`・`xhigh` (既定 `high`、`minimal` と無効化は不可)。3.8 Flash は `low`〜`high` (既定 `medium`)。
//   台本は JSON スキーマの出力で深い推論は要らないので、Hydrogen は `low` にする。ただし文を書く段だけは
//   `high` にする (`DEFAULT_STAGE_MODEL_SETTINGS`)。
// モデル名と無料枠は版ごとに変わるので、見直すときは公式の一覧を確かめてから書き換える。

/** LLM を呼ぶ段。題材選び (select)・事実の整理 (facts)・構成 (outline)・文を書く (write)・見直し (review) */
export const LLM_STAGES = ["select", "facts", "outline", "write", "review"] as const;
export type LlmStage = (typeof LLM_STAGES)[number];

/**
 * 使う順の既定。設定 (`config/videoforge.json` の `llm.modelOrder`) で上書きできる。
 * Gemini の無料枠を先に使い、どちらも使えないときだけ、有料の Claude Haiku に回る。
 * 各モデルは 1 回の呼び出しにつき 1 度だけ試す (同じモデルでのやり直し・待ち・周回はしない)。
 */
export const DEFAULT_MODEL_ORDER: readonly string[] = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "claude-haiku-5-5",
];

/**
 * 文を書く段 (語り・Shorts の場面・テロップ) の既定の順。頭の良いモデルを優先し、
 * Gemini 4 Hydrogen の次に Claude Sonnet 5.5 を置く。設定 (`llm.stageModelOrder.write`) で上書きできる。
 * 書いていない段は、`modelOrder` の順を使う。
 */
export const DEFAULT_WRITE_MODEL_ORDER: readonly string[] = [
  "gemini-4-hydrogen",
  "claude-sonnet-5-5",
  "gemini-3.8-flash",
  "claude-haiku-5-5",
];
export const DEFAULT_STAGE_MODEL_ORDER: Readonly<Partial<Record<LlmStage, readonly string[]>>> = {
  write: DEFAULT_WRITE_MODEL_ORDER,
};
export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** モデル名から、どの提供元の API で呼ぶかを決める。知らない名前は `undefined` */
export function providerOf(model: string): "gemini" | "anthropic" | undefined {
  if (model.startsWith("gemini-")) return "gemini";
  if (model.startsWith("claude-")) return "anthropic";
  return undefined;
}

/**
 * Claude の API のモデル名・単価・出力の上限。公式のドキュメント (モデルの一覧と料金のページ、
 * https://platform.claude.com/docs/en/about-claude/models/overview) で確かめた日: 2026-12-03。
 * - モデル名は `claude-haiku-5-5`・`claude-sonnet-5-5` (日付の接尾辞はない)。thinking は adaptive が既定で、
 *   深さは `output_config.effort` で決める。既定は Haiku が `medium`、Sonnet が `high` なので、
 *   どちらも `medium` を明示する。
 * - `thinking.budget_tokens` (手動の予算) と `thinking: {"type": "disabled"}` は、どちらのモデルでも
 *   400 のエラーになるので送らない (thinking は指定しない)。`temperature` などのサンプリングの値も送らない。
 * - 単価は、100 万トークンあたりの米ドル。Haiku は、入力が 100K トークンを超える呼び出しだけ、入出力とも
 *   高い単価になる。Sonnet は一律。
 * - 非ストリーミングの呼び出しでは、`max_tokens` を大きくしすぎると SDK が断るので、台本に足りる 16000 にする。
 *   thinking の分も `max_tokens` に入る。
 */
export const CLAUDE_HAIKU_MODEL = "claude-haiku-5-5";
export const CLAUDE_SONNET_MODEL = "claude-sonnet-5-5";
export interface ClaudePricing {
  input: number;
  output: number;
  /** 入力が `longInputThresholdTokens` を超える呼び出しの単価。ないモデルは一律 */
  longInput?: number;
  longOutput?: number;
  longInputThresholdTokens?: number;
}
export const CLAUDE_PRICING_USD_PER_MTOK: Readonly<Record<string, ClaudePricing>> = {
  [CLAUDE_HAIKU_MODEL]: {
    input: 0.1,
    output: 0.5,
    longInput: 0.5,
    longOutput: 2.5,
    longInputThresholdTokens: 100_000,
  },
  [CLAUDE_SONNET_MODEL]: { input: 2, output: 10 },
};
export const CLAUDE_MAX_TOKENS = 16_000;

/** Claude の 1 回の呼び出しの概算の費用 (米ドル)。単価を知らないモデルは `undefined` */
export function estimateClaudeCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | undefined {
  const p = CLAUDE_PRICING_USD_PER_MTOK[model];
  if (!p) return undefined;
  const long = p.longInputThresholdTokens !== undefined && inputTokens > p.longInputThresholdTokens;
  const inputRate = long ? (p.longInput ?? p.input) : p.input;
  const outputRate = long ? (p.longOutput ?? p.output) : p.output;
  return (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000;
}

/** 1 回の呼び出しを待つ既定の上限 (ミリ秒) */
export const LLM_TIMEOUT_MS = 120_000;

/**
 * モデルごとの thinking (Gemini) と effort (Claude)、タイムアウトの既定。
 * ないモデルは、モデルの既定と `LLM_TIMEOUT_MS`。
 */
export const DEFAULT_MODEL_SETTINGS: Readonly<Record<string, ModelSettings>> = {
  "gemini-4-hydrogen": { thinkingLevel: "low", timeoutMs: 90_000 },
  "claude-haiku-5-5": { effort: "medium" },
  "claude-sonnet-5-5": { effort: "medium" },
};

/**
 * 段ごとに上書きする設定 (段 → モデル → 設定)。書いていない段とモデルは、`DEFAULT_MODEL_SETTINGS` を使う。
 * 文を書く段の Gemini 4 Hydrogen は、語りの言い回しを考えるため thinking を `high` にする。
 * 他の段は `low` のまま。thinking の水準は公式の thinking のページ
 * (https://ai.google.dev/gemini-api/docs/thinking。確かめた日: 2026-12-03) で、Hydrogen は
 * `low`・`medium`・`high`・`xhigh` を受け付け、既定は `high`。`high` は受け付けるので、`medium` にはしない。
 * タイムアウトは 180 秒。thinking の分だけ 1 回の呼び出しが長くなるため。
 */
export const DEFAULT_STAGE_MODEL_SETTINGS: Readonly<
  Partial<Record<LlmStage, Readonly<Record<string, ModelSettings>>>>
> = {
  write: { "gemini-4-hydrogen": { thinkingLevel: "high", timeoutMs: 180_000 } },
};

/**
 * 1 回の実行で LLM を API に実際に送る回数の上限 (使い切りで飛ばしたモデルは数えない)。
 * 呼び出しは 5 つの段 (題材選び・事実・構成・文を書く・見直し)。各モデルは呼び出しごとに 1 回だけ試すので、
 * 順調なら 5 回。出力の検査に落ちて、すべてのモデルへ回っても、文を書く段が 4 つ、ほかの 4 つが 3 つずつで
 * 4 + 4 × 3 = 16 回。スキーマが断られた Gemini を JSON モードで送り直す分の余裕を見て、20 回。
 */
export const DEFAULT_MAX_CALLS_PER_RUN = 20;

/**
 * 1 回の実行で、1 つのモデルを呼ぶ回数の上限。Gemini の 1 日の無料枠は、モデルごとに 20 回 (確かめた日: 2026-12-01)。
 * 順調なら、段ごとの先頭のモデル (Gemini 4 Hydrogen) に 5 回 (選定 1 + 台本 4) が集まる。
 * 8 回にすると、1 つのモデルに集まっても 12 回は残り、その日のうちに手で 1 回やり直せる。
 */
export const DEFAULT_MAX_CALLS_PER_MODEL = 8;

/** すべてのモデルが 1 日の枠を使い切ったときの、エラーの文 */
export const QUOTA_EXHAUSTED_MESSAGE =
  "Gemini の無料枠を使い切った。太平洋時間の 0 時 (日本時間の 17 時。夏時間の間は 16 時) 以降に再実行する";

/** 通知に渡す、無料枠の使い切りを表す失敗の種類 */
export const QUOTA_EXHAUSTED_ERROR_KIND = "gemini_quota_exhausted";

/** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒)。25 分 */
export const DEFAULT_MAX_TOTAL_MS = 25 * 60_000;

/**
 * 手元の `claude -p` (Claude Code) を LLM にするときの設定。手元の実行だけで使い、GitHub Actions では使わない。
 * 公式のドキュメント (CLI の参照、https://code.claude.com/docs/en/cli-reference) と `claude --help` で
 * 確かめた日: 2026-12-05。`--model` は別名 (`sonnet`・`haiku`) か、モデルの名前を受け付ける。
 * 契約の枠 (定額) を使うので、軽い段は Haiku にして消費を抑え、文を書く段などは Sonnet にする。
 * 出力が検証に落ちたときだけ、同じモデルに作り直させる (`CLAUDE_CODE_INVALID_OUTPUT_RETRIES`)。
 * `claude -p` の構造化出力は、配列の最大数などの数の制約を強制しないので、上限を超えることがある。
 * モデルの割り当ては、設定の `llm.claudeCodeModels` で段ごとに変えられる。
 * 軽い見直しの段だけ Haiku にし、題材選び・事実・構成・文を書く段は Sonnet にする。
 */
export const CLAUDE_CODE_COMMAND = "claude";
export const CLAUDE_CODE_TIMEOUT_MS = 300_000;
/**
 * 出力が検証に落ちたとき、同じモデルに作り直させる回数の既定 (合計は 1 + この回数)。
 * 設定の `llm.claudeCodeRetries` で変える。手元の生成で、1 回の作り直しでは重なりの検査に
 * 届かないことがあったので 2 回にした。段は 5 つなので、全部が使い切っても 15 回で、
 * 1 回の実行の上限 (`DEFAULT_MAX_CALLS_PER_RUN`) の中に収まる。
 */
export const CLAUDE_CODE_INVALID_OUTPUT_RETRIES = 2;
export const LLM_PROVIDER_CHOICES = ["claude-code"] as const;
export type LlmProviderChoice = (typeof LLM_PROVIDER_CHOICES)[number];
export const CLAUDE_CODE_STAGE_MODELS: Readonly<Record<LlmStage, string>> = {
  select: "sonnet",
  facts: "sonnet",
  outline: "sonnet",
  write: "sonnet",
  review: "haiku",
};
