// 画面のテロップ (語りの要点を縮めた 1〜2 行)。語りの全文の字幕の代わりに、Shorts の図の下の帯に出す。
// 台本の検査と、描画の予備 (語りの文から機械的に作る) が、同じ決まりを使う。

/** テロップの字数の上限の既定 (空白と改行を除く)。設定 `script.captionChars` で変える */
export const CAPTION_CHARS_DEFAULT = 24;
/** テロップの 1 行の目安の字数 (全角) */
export const CAPTION_LINE_CHARS = 12;
/** テロップの行数の上限 */
export const CAPTION_MAX_LINES = 2;
/** 光らせる語の数の上限 */
export const HIGHLIGHTS_MAX = 2;
/** テロップの字のうち、語りにもある字の割合の下限。語りにない語が多いテロップは使わない */
export const CAPTION_COVERAGE_MIN = 0.7;

const PUNCTUATION = /[、。，．,.！？!?]/gu;

/** 空白と改行を除いた字数 */
export function captionLength(text: string): number {
  return [...text.replace(/\s+/gu, "")].length;
}

const compact = (text: string): string => text.normalize("NFKC").replace(/\s+/gu, "");

/** テロップの字のうち、語りにもある字の割合 (記号と空白は数えない) */
export function captionCoverage(caption: string, narration: string): number {
  const have = new Set([...compact(narration)]);
  const chars = [...compact(caption).replace(PUNCTUATION, "")];
  if (chars.length === 0) return 0;
  return chars.filter((ch) => have.has(ch)).length / chars.length;
}

/** 行の幅の目安 (全角 = 1、半角 = 0.55) */
function width(text: string): number {
  let w = 0;
  for (const ch of text) w += (ch.codePointAt(0) ?? 0) < 0x80 ? 0.55 : 1;
  return w;
}

/** 長い 1 行を、2 行に割る。空白があれば真ん中にいちばん近い空白で、なければ真ん中で */
export function breakCaption(text: string, lineChars = CAPTION_LINE_CHARS): string {
  if (text.includes("\n") || width(text) <= lineChars) return text;
  const chars = [...text];
  const mid = Math.ceil(chars.length / 2);
  let best = -1;
  chars.forEach((ch, i) => {
    if (ch === " " && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  });
  if (best > 0) return `${chars.slice(0, best).join("")}\n${chars.slice(best + 1).join("")}`;
  return `${chars.slice(0, mid).join("")}\n${chars.slice(mid).join("")}`;
}

/** テロップとして使える形か。句読点は取り除き、行は空白を整える。使えなければ無し */
export function cleanCaption(
  raw: string,
  narration: string,
  max = CAPTION_CHARS_DEFAULT,
): string | undefined {
  const lines = raw
    .replace(PUNCTUATION, " ")
    .split(/\r?\n/u)
    .map((line) => line.replace(/\s+/gu, " ").trim())
    .filter((line) => line !== "");
  if (lines.length === 0 || lines.length > CAPTION_MAX_LINES) return undefined;
  const caption = lines.join("\n");
  if (captionLength(caption) > max) return undefined;
  if (captionCoverage(caption, narration) < CAPTION_COVERAGE_MIN) return undefined;
  return caption;
}

/**
 * 語りの文から機械的に作るテロップ (予備)。句読点で文を分けて空白でつなぎ、
 * 上限を超えるときは、収まる前の文だけにし、1 つ目の文が長すぎるときは字を切って `…` を付ける。
 */
export function fallbackCaption(narration: string, max = CAPTION_CHARS_DEFAULT): string {
  const clauses = narration
    .split(/[、。，．,.！？!?]/u)
    .map((clause) => clause.replace(/\s+/gu, " ").trim())
    .filter((clause) => clause !== "");
  let text = "";
  for (const clause of clauses) {
    const next = text === "" ? clause : `${text} ${clause}`;
    if (captionLength(next) > max) break;
    text = next;
  }
  if (text === "") {
    const first = [...(clauses[0] ?? narration.trim())];
    text = first.length <= max ? first.join("") : `${first.slice(0, max - 1).join("")}…`;
  }
  return breakCaption(text === "" ? "…" : text);
}

/** 光らせる語のうち、テロップの中にある (空白と改行を無視して) ものだけを、重ならない最大 2 つ。 */
export function cleanHighlights(caption: string, raw: readonly string[]): string[] {
  const body = compact(caption);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of raw) {
    const w = compact(word);
    if (w === "" || seen.has(w) || !body.includes(w)) continue;
    seen.add(w);
    out.push(word.trim());
    if (out.length >= HIGHLIGHTS_MAX) break;
  }
  return out;
}

/** テロップの字ごとに、光らせるか。空白と改行は false */
export function highlightMask(caption: string, highlights: readonly string[]): boolean[] {
  const chars = [...caption];
  const index: number[] = [];
  const body: string[] = [];
  chars.forEach((ch, i) => {
    if (!/\s/u.test(ch)) {
      index.push(i);
      body.push(ch.normalize("NFKC"));
    }
  });
  const text = body.join("");
  const mask = chars.map(() => false);
  for (const word of highlights) {
    const w = compact(word);
    if (w === "") continue;
    let from = 0;
    for (;;) {
      const at = text.indexOf(w, from);
      if (at < 0) break;
      for (let k = at; k < at + [...w].length; k++) {
        const i = index[k];
        if (i !== undefined) mask[i] = true;
      }
      from = at + 1;
    }
  }
  return mask;
}
