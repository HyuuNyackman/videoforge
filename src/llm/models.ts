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
 * 1 回の実行で LLM を API に実際に送る回数の上限 (やり直しを含む。使い切りで飛ばしたモデルは数えない)。
 * 台本は 4 つの段階 (事実・構成・書く・見直し) に分け、選定の 1 回と合わせて、順調なら 5 回で済む。
 * 見積もり (確かめた日: 2026-12-02): 段階ごとに、出力が検証に落ちて作り直す 1 回を足しても、
 * 選定 1 + 台本 4 × 2 = 9 回。一時的な失敗 (503 など) のやり直しが全部の呼び出しに 1 回ずつ付いても 18 回。
 * 余裕を見て 24 回のまま。1 日の無料枠 (モデルごとに 20 回) には、順調な 1 回の実行で 5 回を使う。
 * 1 分あたり 5 回 (RPM) の上限は、段階が前の出力を待つ順番の呼び出しで、1 回に数十秒かかるので、
 * 超えても 429 の待ちで通る。
 */
export const DEFAULT_MAX_CALLS_PER_RUN = 24;

/**
 * 1 回の実行で、1 つのモデルを呼ぶ回数の上限。1 日の無料枠は、モデルごとに 20 回 (確かめた日: 2026-12-01)。
 * 8 回にすると、1 つのモデルに集まっても 12 回は残り、その日のうちに手で 1 回やり直せる。
 * 台本の段階は成功したモデルから続けるので、順調なら 1 つのモデルに 5 回 (選定 1 + 台本 4) が集まる。
 * すべての段階が 1 回ずつ作り直しになると 9 回になり、9 回目は次のモデルへ回る。
 */
export const DEFAULT_MAX_CALLS_PER_MODEL = 8;

/** 429 の応答が示す待ち時間が、これを超えるときは待たない (ミリ秒)。1 分あたりの上限は 1 分以内に明けるため */
export const MAX_QUOTA_RETRY_DELAY_MS = 90_000;

/** すべてのモデルが 1 日の枠を使い切ったときの、エラーの文 */
export const QUOTA_EXHAUSTED_MESSAGE =
  "Gemini の無料枠を使い切った。太平洋時間の 0 時 (日本時間の 17 時。夏時間の間は 16 時) 以降に再実行する";

/** 通知に渡す、無料枠の使い切りを表す失敗の種類 */
export const QUOTA_EXHAUSTED_ERROR_KIND = "gemini_quota_exhausted";

/** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒)。25 分 */
export const DEFAULT_MAX_TOTAL_MS = 25 * 60_000;
