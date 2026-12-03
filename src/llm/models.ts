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
//   台本は JSON スキーマの出力で深い推論は要らないので、Hydrogen は `low` にする。
// モデル名と無料枠は版ごとに変わるので、見直すときは公式の一覧を確かめてから書き換える。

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
 * - モデル名は `claude-haiku-5-5` (日付の接尾辞はない)。thinking は adaptive が既定で、深さは
 *   `output_config.effort` (既定 `medium`) で決める。`thinking.budget_tokens` (手動の予算) はこのモデルでは
 *   エラーになるので送らない。`temperature` などのサンプリングの値も送らない。
 * - 単価は、100 万トークンあたりの米ドル。入力が 100K トークンを超える呼び出しは、入出力とも高い単価になる。
 * - 非ストリーミングの呼び出しでは、`max_tokens` を大きくしすぎると SDK が断るので、台本に足りる 16000 にする。
 *   thinking の分も `max_tokens` に入る。
 */
export const CLAUDE_HAIKU_MODEL = "claude-haiku-5-5";
export const CLAUDE_PRICING_USD_PER_MTOK = {
  input: 0.1,
  output: 0.5,
  longInput: 0.5,
  longOutput: 2.5,
  longInputThresholdTokens: 100_000,
} as const;
export const CLAUDE_MAX_TOKENS = 16_000;

/** Claude の 1 回の呼び出しの概算の費用 (米ドル)。入力が 100K トークンを超えるなら高い単価で数える */
export function estimateClaudeCostUsd(inputTokens: number, outputTokens: number): number {
  const p = CLAUDE_PRICING_USD_PER_MTOK;
  const long = inputTokens > p.longInputThresholdTokens;
  return (
    (inputTokens * (long ? p.longInput : p.input) +
      outputTokens * (long ? p.longOutput : p.output)) /
    1_000_000
  );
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
};

/**
 * 1 回の実行で LLM を API に実際に送る回数の上限 (使い切りで飛ばしたモデルは数えない)。
 * 台本は 4 つの段階 (事実・構成・書く・見直し) に分け、選定の 1 回と合わせて 5 つの呼び出しがある。
 * 各モデルは呼び出しごとに 1 回だけ試すので、順調なら 5 回。出力の検査に落ちて、すべてのモデルへ回っても
 * 5 × 3 = 15 回。スキーマが断られた Gemini を JSON モードで送り直す分の余裕を見て、18 回。
 */
export const DEFAULT_MAX_CALLS_PER_RUN = 18;

/**
 * 1 回の実行で、1 つのモデルを呼ぶ回数の上限。Gemini の 1 日の無料枠は、モデルごとに 20 回 (確かめた日: 2026-12-01)。
 * 台本の段階は成功したモデルから続けるので、順調なら 1 つのモデルに 5 回 (選定 1 + 台本 4) が集まる。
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
