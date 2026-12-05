import { NO_LINE_START, textWidth, wrapSubtitle } from "./subtitle.js";

/** 大きい順の字の大きさから、`fits` を満たす最初のものを選ぶ。どれも満たさなければ最小 */
export function pickSize(sizes: readonly number[], fits: (size: number) => boolean): number {
  const sorted = [...sizes].sort((a, b) => b - a);
  for (const size of sorted) if (fits(size)) return size;
  return sorted[sorted.length - 1] ?? 0;
}

/** 幅 `maxWidth` (全角 = 1) を超える行を、文字の途中で折る (URL のように切れ目のない語のため)。行数ぶんに等分し、行頭に置けない文字は前の行に残す */
export function hardWrap(rows: readonly string[], maxWidth: number): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const chars = [...row];
    const lines = Math.ceil(textWidth(row) / maxWidth);
    if (lines <= 1) {
      if (row !== "") out.push(row);
      continue;
    }
    const target = Math.ceil(chars.length / lines);
    let current = "";
    let count = 0;
    let made = 0;
    chars.forEach((ch, i) => {
      const next = chars[i + 1];
      current += ch;
      count++;
      const full = textWidth(current + (next ?? "")) > maxWidth;
      const atTarget = count >= target && made < lines - 1;
      // 次の文字が行頭に置けない文字 (小さい仮名・長音・句読点) なら、その文字も同じ行に入れる
      const stick =
        next !== undefined && NO_LINE_START.test(next) && textWidth(current + next) <= maxWidth;
      if (next !== undefined && (full || atTarget) && !stick) {
        out.push(current);
        made++;
        current = "";
        count = 0;
      }
    });
    if (current !== "") out.push(current);
  }
  return out;
}

/** 文節で折り返し、1 語で上限を超える行は文字の途中で折る。`widthPx` は置ける幅、`fontSize` は字の大きさ */
export function wrapToWidth(text: string, widthPx: number, fontSize: number): string[] {
  const max = widthPx / fontSize;
  return hardWrap(wrapSubtitle(text, max), max);
}

/** `rows` を `maxRows` 行までにし、切ったときは最後の行の末尾を省いて `…` を付ける */
export function clampRows(rows: readonly string[], maxRows: number, maxWidth: number): string[] {
  if (rows.length <= maxRows) return [...rows];
  const kept = rows.slice(0, maxRows);
  const chars = [...(kept[maxRows - 1] ?? "")];
  while (chars.length > 0 && textWidth(`${chars.join("")}…`) > maxWidth) chars.pop();
  kept[maxRows - 1] = `${chars.join("")}…`;
  return kept;
}

/** 等幅のフォントの、半角 1 字の幅 (em)。全角は 1em */
export const MONO_ADVANCE = 0.6;

function monoWidth(ch: string): number {
  return (ch.codePointAt(0) ?? 0) < 0x80 ? MONO_ADVANCE : 1;
}

/** コードを、行ごとに `widthPx` に収まるよう文字で折る (インデントは保つ) */
export function wrapCode(code: string, widthPx: number, fontSize: number): string[] {
  const max = widthPx / fontSize;
  const out: string[] = [];
  for (const line of code.split("\n")) {
    let current = "";
    let width = 0;
    for (const ch of line) {
      const w = monoWidth(ch);
      if (current !== "" && width + w > max) {
        out.push(current);
        current = "";
        width = 0;
      }
      current += ch;
      width += w;
    }
    out.push(current);
  }
  return out;
}

export interface FittedCode {
  fontSize: number;
  rows: string[];
}

export interface FitCodeOptions {
  widthPx: number;
  heightPx: number;
  fontSizes: readonly number[];
  lineHeight: number;
}

/** コードを、領域に収まる最も大きい字で出す。最小の字でも収まらなければ、あふれる行を省いて `…` を付ける */
export function fitCode(code: string, options: FitCodeOptions): FittedCode {
  const { widthPx, heightPx, fontSizes, lineHeight } = options;
  const rowsAt = (size: number) => wrapCode(code, widthPx, size);
  const fits = (size: number) => rowsAt(size).length * size * lineHeight <= heightPx;
  const fontSize = pickSize(fontSizes, fits);
  const rows = rowsAt(fontSize);
  const maxRows = Math.max(1, Math.floor(heightPx / (fontSize * lineHeight)));
  if (rows.length <= maxRows) return { fontSize, rows };
  return { fontSize, rows: clampRows(rows, maxRows, widthPx / fontSize) };
}
