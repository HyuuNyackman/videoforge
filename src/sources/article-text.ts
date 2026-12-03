// 記事の本文 (HTML・Markdown) から、読める文字だけを取り出す。
// コードの塊は残し、画像・スクリプト・装飾は除く。

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#")) {
      const code =
        name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** 行ごとに空白をつめ、3 つ以上続く空行を 1 つにする。 */
function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const DROPPED_BLOCKS =
  /<(script|style|noscript|svg|iframe|canvas|video|audio|picture|form|button|template|head)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK_TAGS =
  /<\/?(p|div|br|ul|ol|h[1-6]|tr|table|blockquote|section|article|header|footer|hr|figure|figcaption|details|summary)\b[^>]*>/gi;

/** 記事の HTML から本文の文字を取り出す。`<pre>` はコードの塊として、改行を残して ``` で囲む。 */
export function htmlToText(html: string): string {
  const codeBlocks: string[] = [];
  const withoutCode = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(DROPPED_BLOCKS, " ")
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_, inner: string) => {
      const code = decodeEntities(inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
        .replace(/\r\n?/g, "\n")
        .replace(/^\n+|\s+$/g, "");
      codeBlocks.push(code);
      return `\n\uE000CODE${codeBlocks.length - 1}\uE001\n`;
    });
  const prose = withoutCode
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(BLOCK_TAGS, "\n")
    .replace(/<[^>]*>/g, "");
  const text = tidy(decodeEntities(prose));
  return text.replace(
    /\uE000CODE(\d+)\uE001/g,
    (_, index: string) => `\`\`\`\n${codeBlocks[Number(index)]}\n\`\`\``,
  );
}

/** Qiita の API の `body` (Markdown) から、本文の文字を取り出す。コードの塊は残し、画像・HTML の部品・装飾は除く。 */
export function markdownToText(markdown: string): string {
  const out: string[] = [];
  let inFence = false;
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      out.push("```");
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    out.push(
      line
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*([-*_])(\s*\1){2,}\s*$/, "")
        .replace(/(\*\*|__|~~)/g, ""),
    );
  }
  // 閉じていない fence は、そこまでをコードとして残す。Markdown に混ざった HTML の部品は除く
  const joined = out
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(DROPPED_BLOCKS, " ");
  const parts = joined.split(/(```[\s\S]*?(?:```|$))/g);
  return parts
    .map((part, index) => (index % 2 === 1 ? part : decodeEntities(part.replace(/<[^>]*>/g, ""))))
    .join("")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
