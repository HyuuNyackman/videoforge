import type { ModelSettings, RetryPolicy } from "./types.js";

// モデル名と API の場所。公式のドキュメント (AI Studio のモデルの一覧) で確かめた日: 2026-12-01。
// - Gemini: 次の 5 つが安定版として載っていて、どれも構造化出力に対応している。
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
//   | Gemini 3.6 Flash      | `gemini-3.6-flash`      | 5   | 250K | 20  |
//   | Gemini 3.5 Flash Lite | `gemini-3.5-flash-lite` | 15  | 250K | 500 |
//   | Gemini 3.1 Flash Lite | `gemini-3.1-flash-lite` | 15  | 250K | 500 |
//
//   `gemini-2.5-flash` は 2026-12-01 から別のモデルへ自動で回されるので使わない。
//   `gemini-3.1-flash-lite-preview` は停止済みなので使わない。
// - thinking の水準 (公式の thinking のページ、確かめた日: 2026-12-01): Hydrogen は `low`・`medium`・
//   `high`・`xhigh` (既定 `high`、`minimal` と無効化は不可)。3.8 Flash は `low`〜`high` (既定 `medium`)。
//   3.6 Flash は `minimal`〜`high` (既定 `medium`)。3.5 Flash Lite は `minimal`〜`high` (既定 `minimal`)。
//   台本は JSON スキーマの出力で深い推論は要らないので、Hydrogen は `low` にする。
// モデル名と無料枠は版ごとに変わるので、見直すときは公式の一覧を確かめてから書き換える。

/** 使う順の既定。設定 (`config/videoforge.json` の `llm.geminiModels`) で上書きできる */
export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
];
export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** 1 回の呼び出しを待つ既定の上限 (ミリ秒) */
export const LLM_TIMEOUT_MS = 120_000;

/** モデルごとの thinking とタイムアウトの既定。ないモデルは、モデルの既定の thinking と `LLM_TIMEOUT_MS` */
export const DEFAULT_MODEL_SETTINGS: Readonly<Record<string, ModelSettings>> = {
  "gemini-4-hydrogen": { thinkingLevel: "low", timeoutMs: 90_000 },
};

/**
 * 一時的な失敗 (503・429・タイムアウト・接続の失敗) のやり直し。1 つのモデルでは 15 秒待って 1 回だけやり直し、
 * だめなら次のモデルへ回る。すべてのモデルがだめなら 60 秒待って、もう 1 周する (2 周まで)。
 */
export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  retryWaitMs: 15_000,
  rounds: 2,
  roundGapMs: 60_000,
};

/**
 * 1 回の実行で LLM を呼ぶ回数の上限 (やり直しを含む)。無料枠は 1 日にモデルごと 20 回なので、
 * すべてが 1 つのモデルに集まっても、手で 1 回やり直せるよう 16 回にする。
 */
export const DEFAULT_MAX_CALLS_PER_RUN = 16;

/** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒)。25 分 */
export const DEFAULT_MAX_TOTAL_MS = 25 * 60_000;
