const MAX_DESCRIPTION = 600;

/** HTML のタグを外して空白をつめ、長すぎるときは切る。要約の下ごしらえ用。 */
export function plainText(html: string, max = MAX_DESCRIPTION): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return [...text].length > max ? `${[...text].slice(0, max).join("")}…` : text;
}

/** 日時の文字列を ISO 8601 (UTC) にする。読めなければ undefined。 */
export function toIsoDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}
