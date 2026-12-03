// 見た目のパターンを動画にしたときの時間割 (横、15 秒、30fps、音声なし)。
// 数字はここだけに書く。描く側は、ここの関数と定数を読む。
//
//   0〜6 秒    冒頭の場面 (静止画と同じ内容。入りの動きは各パターンのファイルで付ける)
//   6〜7 秒    切り替え。覆いが 6.5 秒で一番濃くなり、その下で箇条書きの場面に替わる
//   7〜15 秒   箇条書きの場面。3 項目が 1 つずつ入り、今の項目を強調する
//
// 箇条書きの場面の数字は、その場面の中のフレーム (切り替えの 6.5 秒を 0 とする)。

export const VIDEO_FPS = 30;
export const VIDEO_FRAMES = 450;

/** 切り替えの始まり・一番濃いところ・終わり (全体のフレーム) */
export const SWITCH_START = 180;
export const SWITCH_PEAK = 195;
export const SWITCH_END = 210;

/** 箇条書きの場面が始まるフレーム (全体)。覆いが一番濃いところから描く */
export const BULLETS_START = SWITCH_PEAK;

/** 箇条書きの場面の中で、各項目が入り始めるフレーム (全体の 7.0 秒、7.4 秒、7.8 秒に当たる) */
export const BULLET_ENTER = [15, 27, 39] as const;

/** 箇条書きの場面の中で、強調が項目 0・1・2 に移るフレーム (全体の 8.0 秒、10.5 秒、12.5 秒に当たる) */
export const FOCUS_START = [45, 120, 180] as const;

/** 強調が切り替わるときに、何フレームかけて変えるか */
const FOCUS_FADE = 10;

/**
 * 切り替えの覆いの濃さ (0〜1)。`SWITCH_START` と `SWITCH_END` で 0、`SWITCH_PEAK` で 1 の三角。
 */
export function coverAt(frame: number): number {
  if (frame <= SWITCH_START || frame >= SWITCH_END) return 0;
  if (frame <= SWITCH_PEAK) return (frame - SWITCH_START) / (SWITCH_PEAK - SWITCH_START);
  return (SWITCH_END - frame) / (SWITCH_END - SWITCH_PEAK);
}

/**
 * 箇条書きの場面の中で、今強調している項目の番号 (0〜2)。まだ強調が無いときは -1。
 */
export function focusIndex(localFrame: number): number {
  if (localFrame < FOCUS_START[0]) return -1;
  if (localFrame < FOCUS_START[1]) return 0;
  if (localFrame < FOCUS_START[2]) return 1;
  return 2;
}

/**
 * 項目 `index` の強調の濃さ (0〜1)。その項目の区間に入ると上がり、次の項目に移ると下がる。
 * 区間の端では `FOCUS_FADE` フレームかけて変える。
 */
export function focusAmount(localFrame: number, index: 0 | 1 | 2): number {
  const start = FOCUS_START[index];
  const next = index < 2 ? FOCUS_START[index + 1] : undefined;
  const rise = clamp01((localFrame - start) / FOCUS_FADE);
  const fall = next === undefined ? 1 : clamp01((next - localFrame) / FOCUS_FADE);
  return Math.min(rise, fall);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
