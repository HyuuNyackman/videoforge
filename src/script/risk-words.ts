// 警告の場面 (`warning`) を使ってよい文の条件。リスク・脆弱性・非推奨・破壊的変更などの語があるときだけ使う。
// 「注意」「ただし」のような、ふつうの言い回しでは使わない。

export const RISK_WORDS = [
  "リスク",
  "危険",
  "脆弱",
  "非推奨",
  "破壊的",
  "廃止",
  "漏洩",
  "漏れ",
  "攻撃",
  "不正",
  "悪意",
  "セキュリティ",
  "マルウェア",
  "ウイルス",
  "障害",
  "サポート終了",
  "互換性",
  "deprecated",
  "vulnerab",
  "breaking",
] as const;

/** 1 本の動画で、警告の場面を使える回数 */
export const WARNING_MAX_PER_VIDEO = 1;

/** 文に、リスクの語が含まれるか */
export function hasRiskWord(text: string): boolean {
  const lowered = text.normalize("NFKC").toLowerCase();
  return RISK_WORDS.some((word) => lowered.includes(word.toLowerCase()));
}

/** 警告の場面として使えない理由。使えるなら無し。`used` は、すでに使った回数 */
export function warningProblem(narration: string, used: number): string | undefined {
  if (used >= WARNING_MAX_PER_VIDEO) return `警告は 1 本に ${WARNING_MAX_PER_VIDEO} 回までです`;
  if (!hasRiskWord(narration))
    return "語りにリスク・脆弱性・非推奨・破壊的変更などの語がありません";
  return undefined;
}
