// CrowdGPT の語りの聞き比べ (音声だけ。描画はしない)。同じ 6 文を 3 通りで合成し、
// 各案を 1 本の wav にして runs/prototypes/voice/ に書く。本番の音声合成のコードは変えない。
//   A: 今のまま (speedScale は渡さない)
//   B: 抑揚 intonationScale 1.2、句読点の後の間 pauseLengthScale 1.3
//   C: B に加えて、引っかかりやすい語をユーザー辞書に入れてから合成 (終わったら辞書を元に戻す)
// VOICEVOX ENGINE を Docker で動かしておく (既定は 127.0.0.1:50021)。
//   pnpm tsx scripts/mock/prototype-crowdgpt-voice.ts
// API は VOICEVOX ENGINE 0.26.2 の /openapi.json で確かめた (2026-12-03):
//   AudioQuery の intonationScale・pauseLengthScale (既定 1)、POST /user_dict_word、DELETE /user_dict_word/{uuid}。
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createSpeechEngineClient } from "../../src/speech/client.js";
import {
  PronunciationEntry,
  createUserDictClient,
  withUserDictionary,
} from "../../src/speech/dictionary/index.js";
import { wavDurationMs } from "../../src/speech/wav.js";
import { concatNarration } from "./crowdgpt/audio.js";
import { NARRATION, STYLE_ID as DEFAULT_STYLE_ID } from "./crowdgpt/narration.js";

const BASE_URL = process.env.VOICEVOX_URL ?? "http://127.0.0.1:50021";
// 声は環境変数 VOICEVOX_STYLE_ID で替えられる (例: 青山龍星 ノーマルは 13)。出力先は voice-<ID> になる
const STYLE_ID = Number(process.env.VOICEVOX_STYLE_ID ?? DEFAULT_STYLE_ID);
const OUT = resolve(
  STYLE_ID === DEFAULT_STYLE_ID ? "runs/prototypes/voice" : `runs/prototypes/voice-${STYLE_ID}`,
);

const INTONATION = 1.2;
const PAUSE_SCALE = 1.3;

/** 案 C で辞書に入れる語。アクセント型は「音が下がるモーラの位置」(0 は平板)。筆者の判断で、聞いて決めたものではない */
const DICT_WORDS = [
  { surface: "クラウドジーピーティー", reading: "クラウドジーピーティー", accentType: 0 },
  { surface: "ジーピーユー", reading: "ジーピーユー", accentType: 0 },
  { surface: "パラメータ", reading: "パラメータ", accentType: 3 },
  { surface: "データセンター", reading: "データセンター", accentType: 4 },
] as const;

interface Mora {
  text: string;
}
interface AccentPhrase {
  moras: Mora[];
  accent: number;
  pause_mora: Mora | null;
}
type Query = Record<string, unknown> & { accent_phrases: AccentPhrase[] };

async function post(path: string, params: Record<string, string>, body?: unknown) {
  const response = await fetch(`${BASE_URL}${path}?${new URLSearchParams(params)}`, {
    method: "POST",
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${path} が失敗しました: ${response.status}`);
  return response;
}

/** 読みの文から AudioQuery を作り、`tune` で書き換えて合成する。アクセント句の一覧も返す */
async function synth(text: string, tune: (q: Query) => void) {
  const speaker = String(STYLE_ID);
  const query = (await (await post("/audio_query", { text, speaker })).json()) as Query;
  tune(query);
  const wav = new Uint8Array(await (await post("/synthesis", { speaker }, query)).arrayBuffer());
  const phrases = query.accent_phrases
    .map((p) => `${p.moras.map((m) => m.text).join("")}(${p.accent})${p.pause_mora ? "、" : ""}`)
    .join(" ");
  return { wav, phrases };
}

async function renderAll(tune: (q: Query) => void, prep: (text: string) => string = (t) => t) {
  const wavs: Uint8Array[] = [];
  const phrases: string[] = [];
  for (const line of NARRATION) {
    const r = await synth(prep(line.reading), tune);
    wavs.push(r.wav);
    phrases.push(r.phrases);
  }
  return { wavs, phrases };
}

/**
 * 案 C だけ、「万」と「パラメータ」のあいだに空白を入れる。数字と続けて読むとエンジンが 1 つのアクセント句にし、
 * 辞書の「パラメータ」が効かない。数字「6億5800万」そのものを辞書に入れると、文全体が 1 句 (アクセント型 1) にまとまって悪くなる
 */
const splitNumberUnit = (text: string) => text.replace("万パラメータ", "万 パラメータ");

const tuneB = (q: Query) => {
  q.intonationScale = INTONATION;
  q.pauseLengthScale = PAUSE_SCALE;
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const speech = createSpeechEngineClient({ baseUrl: BASE_URL });
  await speech.health();

  // A: 今のまま。本番と同じクライアントで合成する
  const aWavs: Uint8Array[] = [];
  for (const line of NARRATION) {
    aWavs.push(await speech.synthesize({ text: line.reading, styleId: STYLE_ID }));
  }
  const a = { wavs: aWavs, phrases: (await renderAll(() => {})).phrases };

  const b = await renderAll(tuneB);

  const entries = DICT_WORDS.map((w) => PronunciationEntry.parse({ ...w, mode: "dict" }));
  const c = await withUserDictionary(createUserDictClient({ baseUrl: BASE_URL }), entries, () =>
    renderAll(tuneB, splitNumberUnit),
  );

  const result = { A: a, B: b, C: c };
  const lines: string[] = [];
  for (const [name, r] of Object.entries(result)) {
    const wav = concatNarration(r.wavs);
    await writeFile(join(OUT, `${name}.wav`), wav);
    lines.push(
      `${name}.wav  ${(wavDurationMs(wav) / 1000).toFixed(1)} 秒 (前後と文のあいだの無音を含む)`,
    );
  }

  const readme = [
    `CrowdGPT の語りの聞き比べ (styleId ${STYLE_ID}、VOICEVOX ENGINE 0.26.2)`,
    "同じ 6 文の読みの文を、3 通りで合成した。各ファイルは 6 文を 1 本につないだもの",
    "(先頭 0.4 秒、文のあいだ 0.38 秒、最後 1.3 秒の無音を足している)。",
    "",
    ...lines,
    "",
    "A: 今のまま。speedScale 以外の AudioQuery の値は、エンジンの既定のまま (抑揚 1.0、間の倍率 1.0)。",
    `B: A に加えて intonationScale = ${INTONATION}、pauseLengthScale = ${PAUSE_SCALE} (句読点などの無音時間の倍率。既定 1.0)。`,
    "C: B と同じ値で、合成の前に次の語をユーザー辞書に入れた。合成のあと辞書を元に戻した。",
    ...DICT_WORDS.map(
      (w) => `   ${w.surface} -> ${w.reading}  アクセント型 ${w.accentType}  (優先度 5、普通名詞)`,
    ),
    "   アクセント型は筆者の見立てで、聞いて確かめた値ではない。聞いて直す前提の初期値。",
    "   読みの文は A・B と同じ。ただし C だけ、文 5 の「万パラメータ」を「万 パラメータ」(空白あり) にした。",
    "   数字「6億5800万」は辞書に入れなかった。入れると、文 5 の前半が 1 つのアクセント句 (型 1) にまとまり、かえって不自然になる。",
    "   A の既定では「クラウド/ジー/ピー/ティーは」「ジー/ピー/ユーを」が短い句に切れる。C では 1 句にまとまる (下の一覧で確認)。",
    "",
    "エンジンが付けたアクセント句 (読み(アクセント型)、「、」は句の後に間):",
    ...Object.entries(result).flatMap(([name, r]) => [
      `[${name}]`,
      ...r.phrases.map((p, i) => `  ${i + 1}. ${p}`),
    ]),
    "",
  ].join("\n");
  await writeFile(join(OUT, "README.txt"), readme);
  console.log(readme);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
