import { surfaceKey, type PronunciationEntry } from "../dictionary/index.js";

/** 文に出てくる辞書の語 (その文に効く語)。英数字の表記は、前後に英数字が続くものを除く。 */
export function matchedEntries(
  text: string,
  entries: readonly PronunciationEntry[],
): PronunciationEntry[] {
  const haystack = surfaceKey(text);
  return entries.filter((entry) => {
    const needle = surfaceKey(entry.surface);
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) return false;
      const before = haystack[at - 1] ?? "";
      const after = haystack[at + needle.length] ?? "";
      const edgeWord = (ch: string) => /[a-z0-9]/u.test(ch);
      const startsWord = edgeWord(needle[0]!);
      const endsWord = edgeWord(needle.at(-1)!);
      if (!(startsWord && edgeWord(before)) && !(endsWord && edgeWord(after))) return true;
      from = at + 1;
    }
  });
}
