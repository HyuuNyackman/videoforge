/** 行頭に置かない文字 (句読点・閉じ括弧・長音など) */
export const NO_LINE_START =
  /^[、。，．,.!?！？…：:；;）」』】〉》〕］｝)\]}ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/u;
/** 行末に置かない文字 (開き括弧) */
const NO_LINE_END = /[（「『【〈《〔［｛([{]$/u;

/** 字幕の幅 (全角 = 1、半角 = 0.55)。折り返しの上限の単位 */
export function textWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += (ch.codePointAt(0) ?? 0) < 0x80 ? 0.55 : 1;
  return width;
}

/** 語の区切りで分け、行頭・行末に置けない文字は隣の語にくっつける */
function units(text: string): string[] {
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const out: string[] = [];
  let carry = "";
  for (const { segment } of segmenter.segment(text)) {
    const last = out.length - 1;
    if (carry === "" && last >= 0 && NO_LINE_START.test(segment)) {
      out[last] += segment;
      continue;
    }
    const merged = carry + segment;
    if (NO_LINE_END.test(merged)) {
      carry = merged;
      continue;
    }
    carry = "";
    out.push(merged);
  }
  if (carry !== "") out.push(carry);
  return out;
}

const HAN = /^\p{Script=Han}/u;
const KATAKANA = /^[\p{Script=Katakana}]/u;
const ENDS_HAN = /\p{Script=Han}$/u;
/** 1 字の語を前の語につなげるのは、前の語がこの字数より短いときだけ (漢字だらけの長い文が 1 語にならないように) */
const MAX_GLUED_CHARS = 8;
const ENDS_KATAKANA = /\p{Script=Katakana}$/u;

/**
 * 語の区切りが細かすぎる所をつなげる。1 字だけの漢字・カタカナの語 (「低」「点」「ト」) は、
 * 同じ文字種で終わる前の語、なければ漢字・カタカナで始まる次の語にくっつける (「低コスト」「注意点」)。
 * 中黒 (・) は、前後の語とひと続きにする (「高速・低コスト」)。
 */
function glueCompounds(parts: string[]): string[] {
  const out: string[] = [];
  let single = "";
  const push = (part: string) => {
    const joined = single + part;
    single = "";
    out.push(joined);
  };
  for (const part of parts) {
    const isSingle = [...part].length === 1 && (HAN.test(part) || KATAKANA.test(part));
    const last = out[out.length - 1];
    if (single !== "") {
      if (HAN.test(part) || KATAKANA.test(part)) push(part);
      else {
        push("");
        out.push(part);
      }
    } else if (
      isSingle &&
      last !== undefined &&
      [...last].length < MAX_GLUED_CHARS &&
      ((HAN.test(part) && ENDS_HAN.test(last)) || (KATAKANA.test(part) && ENDS_KATAKANA.test(last)))
    ) {
      out[out.length - 1] = last + part;
    } else if (isSingle) {
      single = part;
    } else out.push(part);
  }
  if (single !== "") out.push(single);

  const glued: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const part = out[i] ?? "";
    const last = glued[glued.length - 1];
    if (last !== undefined && (part.startsWith("・") || last.endsWith("・"))) {
      glued[glued.length - 1] = last + part;
    } else glued.push(part);
  }
  return glued;
}

/** 文節の終わりになる助詞 */
const PARTICLES = new Set([
  "の",
  "は",
  "が",
  "を",
  "に",
  "で",
  "と",
  "も",
  "へ",
  "や",
  "から",
  "まで",
  "より",
  "など",
  "って",
  "ので",
  "けど",
]);

/** 語の並びを、助詞の後ろで分ける */
function splitAfterParticles(parts: string[]): string[] {
  const out: string[] = [];
  let current = "";
  for (const part of parts) {
    current += part;
    if (PARTICLES.has(part)) {
      out.push(current);
      current = "";
    }
  }
  if (current !== "") out.push(current);
  return out;
}

/** 文節の近似: ひらがなで始まる語 (助詞・活用語尾) は、前の語にくっつける */
function phrases(parts: string[], maxWidth: number): string[] {
  const groups: string[][] = [];
  for (const part of glueCompounds(parts)) {
    const last = groups[groups.length - 1];
    if (last && /^\p{Script=Hiragana}/u.test(part)) last.push(part);
    else groups.push([part]);
  }
  // 上限より長くなる塊 (ひらがなが続く文など) は、助詞の後ろで分ける。分けても入りきらない塊は、語ごとに戻す
  return groups.flatMap((g) => {
    if (textWidth(g.join("")) <= maxWidth) return [g.join("")];
    const pieces = splitAfterParticles(g);
    return pieces.flatMap((piece) => (textWidth(piece) > maxWidth ? piecesOf(g, piece) : [piece]));
  });
}

/** 助詞の後ろで分けた塊 `piece` を、元の語 (`g` のうち、その塊に入る語) に戻す */
function piecesOf(g: string[], piece: string): string[] {
  const words: string[] = [];
  let joined = "";
  for (const word of g) {
    if (joined.length >= piece.length) break;
    if (piece.startsWith(joined) && piece.slice(joined.length).startsWith(word)) {
      words.push(word);
      joined += word;
    }
  }
  return words;
}

/**
 * 字幕を、文節 (語の区切りで、助詞や語尾を前の語につなげたもの) の区切りで 1 行の幅の上限 (`maxWidth`) に詰めて折り返す。
 * 英単語の途中では折れず、行頭に句読点や閉じ括弧が来ない。最後の行が 1 文字だけに
 * ならないよう、前の行の終わりの語を送る。1 語が上限を超えるときは、その語だけで 1 行にする。
 */
export function wrapSubtitle(text: string, maxWidth: number): string[] {
  const lines: string[][] = [];
  let current: string[] = [];
  let width = 0;
  for (const unit of phrases(units(text.replace(/\s+/g, " ").trim()), maxWidth)) {
    const w = textWidth(unit);
    if (current.length > 0 && width + w > maxWidth) {
      lines.push(current);
      current = [];
      width = 0;
    }
    current.push(unit);
    width += w;
  }
  if (current.length > 0) lines.push(current);

  const last = lines[lines.length - 1];
  const prev = lines[lines.length - 2];
  if (last && prev && textWidth(last.join("")) <= 1 && prev.length > 1) {
    const moved = prev[prev.length - 1] ?? "";
    if (textWidth(moved + last.join("")) <= maxWidth) {
      prev.pop();
      last.unshift(moved);
    }
  }
  return lines.map((line) => line.join("").trim()).filter((line) => line !== "");
}
