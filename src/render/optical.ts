// 枠の中の文字を上下の中央にそろえるための補正。
// 本文のフォント (Noto Sans JP) は、行の箱の中で英数字の字面が下に寄る。
// 行の箱を中央にそろえたうえで、字の大きさに対する割合 (em) だけ上にずらす。

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** 英数字だけの文字の補正 (em)。負で上へ */
export const LATIN_SHIFT_EM = -0.035;
/** 日本語を含む文字の補正 (em) */
export const CJK_SHIFT_EM = -0.055;

/** 文字に合わせた、上下の補正 (em)。日本語を含めば日本語の字面にそろえる */
export function opticalShiftEm(text: string): number {
  return CJK.test(text) ? CJK_SHIFT_EM : LATIN_SHIFT_EM;
}
