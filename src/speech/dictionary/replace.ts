import type { PronunciationEntry } from "./schema.js";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * `mode: "replace"` の語を、文の中で読みに置き換える。合成に渡す文だけに使い、字幕の文は変えない。
 * 大文字・小文字は区別しない。英数字が前後に続く場合 (`Node.jsx` など) は別の語として置き換えない。
 * 長い表記を先に当て、置き換えた結果は再び置き換えない。
 */
export function applyReplacements(text: string, entries: readonly PronunciationEntry[]): string {
  const targets = entries
    .filter((entry) => entry.mode === "replace")
    .toSorted((a, b) => b.surface.length - a.surface.length);
  if (targets.length === 0) return text;
  const readings = new Map(targets.map((entry) => [entry.surface.toLowerCase(), entry.reading]));
  const alternatives = targets.map((entry) => escapeRegExp(entry.surface)).join("|");
  const pattern = new RegExp(`(?<![A-Za-z0-9])(?:${alternatives})(?![A-Za-z0-9])`, "giu");
  return text.replace(pattern, (match) => readings.get(match.toLowerCase()) ?? match);
}
