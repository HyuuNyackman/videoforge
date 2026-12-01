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
// - Groq: `openai/gpt-oss-120b` は `json_schema` の出力に対応している。
// モデル名と無料枠は版ごとに変わるので、見直すときは公式の一覧を確かめてから書き換える。

/** 使う順の既定。設定 (`config/videoforge.json` の `llm.geminiModels`) で上書きできる */
export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
];
export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const GROQ_MODEL = "openai/gpt-oss-120b";
export const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

/** 1 回の呼び出しを待つ上限 (ミリ秒) */
export const LLM_TIMEOUT_MS = 120_000;
