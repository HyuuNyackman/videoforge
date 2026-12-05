// 数字の場面 (counter) の数が、その文の語りに出る数と合うかの検査。
// 日付・年・版の番号は、量ではないので、数字の場面にしない。

const SCALES: Record<string, number> = { 兆: 1e12, 億: 1e8, 万: 1e4, 千: 1e3, 百: 1e2 };

/** 日付・年・版の番号の表記。数の比べから外す */
const NOT_QUANTITY = [
  /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/gu,
  /\d{1,2}\s*月\s*\d{1,2}\s*日/gu,
  /\d{4}\s*年/gu,
  /\b\d{4}-\d{2}-\d{2}\b/gu,
  /\bv?\d+(?:\.\d+){2,}\b/giu,
  /\bv\d+(?:\.\d+)?\b/giu,
  /バージョン\s*\d+(?:\.\d+)*/gu,
  /\bver\.?\s*\d+(?:\.\d+)*/giu,
];

/** 語りに出る数の一覧 (億・万・千・百の表記、カンマ、小数を、ふつうの数にしたもの。「約」・% は無視) */
export function numbersInNarration(text: string): number[] {
  let t = text.normalize("NFKC");
  for (const pattern of NOT_QUANTITY) t = t.replace(pattern, " ");
  // 「6 億 5800 万」のように、空白で割れた表記をつなぐ
  t = t.replace(/\s+(?=[兆億万千百])/gu, "").replace(/(?<=[兆億万千百])\s+(?=\d)/gu, "");
  const out = new Set<number>();
  const re = /(\d[\d,]*(?:\.\d+)?)([兆億万千百])?/gu;
  let acc = 0;
  let lastEnd = -1;
  let chained = false;
  for (const match of t.matchAll(re)) {
    const raw = Number(match[1]!.replace(/,/gu, ""));
    if (!Number.isFinite(raw)) continue;
    out.add(raw);
    const scale = match[2] === undefined ? 1 : SCALES[match[2]]!;
    const value = raw * scale;
    if (match[2] !== undefined) out.add(value);
    const contiguous = match.index === lastEnd && chained;
    acc = contiguous ? acc + value : value;
    // 続く数と足す (6 億 5800 万)。単位のない数は、あとに単位が続くときだけ
    chained = match[2] !== undefined;
    lastEnd = match.index + match[0].length;
    if (contiguous) out.add(acc);
  }
  return [...out];
}

const same = (a: number, b: number): boolean =>
  Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9);

/** 8 桁の日付 (19xx/20xx 年 + 月日) */
const EIGHT_DIGIT_DATE = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/u;

export interface CounterInput {
  value: number;
  unit: string;
  chips: readonly string[];
}

/**
 * 数字の場面として使えない理由。使えるなら無し。
 * - 8 桁の日付、年 (1900〜2099 で「年」が付くか単位がない)
 * - 単位もチップもない
 * - 語りに出る数と一致しない (単位が億・万・千・兆で始まるときは、その倍率も許す)
 */
export function counterProblem(counter: CounterInput, narration: string): string | undefined {
  const { value, unit, chips } = counter;
  const integer = Number.isInteger(value);
  if (integer && EIGHT_DIGIT_DATE.test(String(value)))
    return "日付のような数 (8 桁) なので数字にしません";
  const text = narration.normalize("NFKC");
  if (
    integer &&
    value >= 1900 &&
    value <= 2099 &&
    (unit.trim() === "" || unit.includes("年") || text.includes(`${value}年`))
  ) {
    return "年のような数なので数字にしません";
  }
  if (unit.trim() === "" && chips.length === 0) return "単位もチップもなく、意味が伝わりません";
  const numbers = numbersInNarration(narration);
  const scale = SCALES[[...unit.trim()][0] ?? ""];
  const ok = numbers.some((n) => same(n, value) || (scale !== undefined && same(n, value * scale)));
  return ok ? undefined : "語りに出る数と一致しません";
}

export interface ChartInput {
  bars: readonly { label: string; value: number }[];
  unit: string;
}

/**
 * グラフの場面として使えない理由。使えるなら無し。
 * - 値が、日付・年のような数
 * - 棒の値が全部同じ (伸びの違いが見えない)
 * - 棒の値が、語りに出る数と一致しない (数字の場面と同じ検査。単位が億・万・千・兆で始まるときは、その倍率も許す)
 */
export function chartProblem(chart: ChartInput, narration: string): string | undefined {
  const text = narration.normalize("NFKC");
  const numbers = numbersInNarration(narration);
  const scale = SCALES[[...chart.unit.trim()][0] ?? ""];
  for (const { label, value } of chart.bars) {
    const integer = Number.isInteger(value);
    if (integer && EIGHT_DIGIT_DATE.test(String(value))) return `${label}: 日付のような数です`;
    if (integer && value >= 1900 && value <= 2099 && text.includes(`${value}年`)) {
      return `${label}: 年のような数です`;
    }
    const ok = numbers.some(
      (n) => same(n, value) || (scale !== undefined && same(n, value * scale)),
    );
    if (!ok) return `${label} (${value}): 語りに出る数と一致しません`;
  }
  if (new Set(chart.bars.map((bar) => bar.value)).size < 2) return "棒の値が全部同じです";
  return undefined;
}
