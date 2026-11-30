// モデル名と API の場所。公式のドキュメントで確かめた日: 2026-11-30。
// - Gemini: モデルの一覧に `gemini-3.8-flash` (安定版)。`gemini-2.5-flash` は
//   2026-12-01 から別のモデルへ自動で回されるので使わない。
// - Groq: `openai/gpt-oss-120b` は `json_schema` の出力に対応している。
// モデル名は版ごとに変わるので、見直すときは公式の一覧を確かめてから書き換える。

export const GEMINI_MODEL = "gemini-3.8-flash";
export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const GROQ_MODEL = "openai/gpt-oss-120b";
export const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

/** 1 回の呼び出しを待つ上限 (ミリ秒) */
export const LLM_TIMEOUT_MS = 120_000;
