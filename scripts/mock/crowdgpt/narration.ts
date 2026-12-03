// CrowdGPT の紹介動画の語り。字幕に出す文 (display) と、音声合成に渡す読みの文 (reading) を分ける。
// 事実の出典は https://github.com/Vxtzq/CrowdGPT の README だけ
// (3 台の組、同じ shard の学習、差分を比べて外れ値を捨てて合わせる、Crowd-v1 は 658M パラメータ、
// CUDA / ROCm / DirectML / XPU / MPS)。

export interface NarrationLine {
  /** 字幕の文。`[[...]]` が強調の語 */
  display: string;
  /** VOICEVOX に渡す読みの文 */
  reading: string;
}

export const NARRATION: readonly NarrationLine[] = [
  {
    display: "データセンターなしで、[[AI]] を育てる。",
    reading: "データセンターなしで、エーアイを育てる。",
  },
  {
    display: "[[CrowdGPT]] は、オープンソースのプロジェクトです。",
    reading: "クラウドジーピーティーは、オープンソースのプロジェクトです。",
  },
  {
    display: "個人の PC の GPU を持ち寄って、\nひとつのモデルを学習します。",
    reading: "個人のピーシーのジーピーユーを持ち寄って、ひとつのモデルを学習します。",
  },
  {
    display: "サーバーが仕事を配り、[[3 台ずつの組]]が、同じデータを学習。",
    reading: "サーバーが仕事を配り、3台ずつの組が、同じデータを学習。",
  },
  {
    display:
      "戻ってきた 3 つの差分を比べて、[[外れたものを捨て]]、\n残りを全体のモデルにまとめます。",
    reading: "戻ってきた3つの差分を比べて、外れたものを捨て、残りを全体のモデルにまとめます。",
  },
  {
    display: "今のモデルは、約 [[6 億 5,800 万]]パラメータ。",
    reading: "今のモデルは、約6億5800万パラメータ。",
  },
  {
    display: "みんなの PC で、[[AI は育つのか]]。",
    reading: "みんなのピーシーで、エーアイは育つのか。",
  },
];

/** 各文が属する場面 (1 から)。場面 2 は 2 文で語る */
export const SCENE_OF_LINE: readonly number[] = [1, 2, 2, 3, 4, 5, 6];

export const SOURCE_URL = "https://github.com/Vxtzq/CrowdGPT";
/** 春日部つむぎ (ノーマル) のスタイル ID。既定の声 */
export const STYLE_ID = 8;

/** 使う声のスタイル ID と、概要欄・画面に出すクレジットのキャラ名 */
export const VOICE_NAMES: Record<number, string> = {
  8: "春日部つむぎ",
  13: "青山龍星",
};

export function voiceCredit(styleId: number): string {
  const name = VOICE_NAMES[styleId];
  if (name === undefined) throw new Error(`クレジットのキャラ名が未登録のスタイルです: ${styleId}`);
  return `VOICEVOX:${name}`;
}
