import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  CLAUDE_CODE_INVALID_OUTPUT_RETRIES,
  DEFAULT_MODEL_ORDER,
  DEFAULT_WRITE_MODEL_ORDER,
  LLM_STAGES,
  DEFAULT_MAX_CALLS_PER_MODEL,
  DEFAULT_MAX_CALLS_PER_RUN,
  DEFAULT_MODEL_SETTINGS,
  DEFAULT_STAGE_MODEL_SETTINGS,
  DEFAULT_MAX_TOTAL_MS,
  providerOf,
} from "../llm/models.js";

/** 設定の値が足りない、または型が違うときのエラー。 */
export class ConfigError extends Error {
  override name = "ConfigError";
}

/** `articleBody.maxChars` に書ける最大の値 (台本の材料に入れるときの上限も、これ) */
export const ARTICLE_BODY_MAX_CHARS_LIMIT = 30_000;

/**
 * Shorts の長さの上限 (ミリ秒)。持ち主の希望 (1 分以内、2026-12-05) で決めた値で、YouTube 側の上限ではない。
 * YouTube の Shorts の長さの上限は、公式の資料で確かめてから見直す。
 */
export const SHORTS_LIMIT_MS = 60_000;

/** モデルごとの thinking (Gemini)・effort (Claude)・タイムアウト */
const ModelSettings = z.strictObject({
  /** Gemini の thinking の水準 (`low`・`medium`・`high` など。モデルが対応するもの) */
  thinkingLevel: z.string().min(1).optional(),
  /** Claude の effort (`output_config.effort`) */
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  /** 1 回の呼び出しを待つ上限 (ミリ秒) */
  timeoutMs: z.number().int().positive().optional(),
});

/** モデルの API 名を使う順に並べたもの。空・重複・提供元が分からない名前は受け付けない */
const ModelOrder = z
  .array(z.string().min(1))
  .min(1)
  .refine((models) => new Set(models).size === models.length, "同じモデルを 2 回書けません")
  .refine(
    (models) => models.every((model) => providerOf(model) !== undefined),
    "モデル名は gemini- か claude- で始めてください",
  );

const SourceId = z.enum(["github-search", "rss", "hn"]);

// 未知のキーはエラーにする (綴りの間違いを黙って無視しない)
export const Config = z.strictObject({
  /** 題材のソース。1 つ以上 */
  sources: z.array(SourceId).min(1),
  /** 作る動画の形式 */
  formats: z
    .array(z.enum(["landscape", "shorts"]))
    .min(1)
    .default(["landscape", "shorts"]),
  /** 実行ごとのディレクトリ (`<runsDir>/<runId>/`) を置く場所 */
  runsDir: z.string().min(1).default("runs"),
  dedupe: z
    .strictObject({
      /** 投稿した題材を、この日数のあいだ選び直さない */
      publishedDays: z.number().int().positive().default(90),
      /** 選んだだけの題材を、この日数のあいだ選び直さない */
      selectedDays: z.number().int().positive().default(3),
    })
    .prefault({}),
  youtube: z
    .strictObject({
      /** YouTube の「合成メディア」の開示の値。既定は false */
      containsSyntheticMedia: z.boolean().default(false),
    })
    .prefault({}),
  /** 題材の選定と台本に使う LLM */
  llm: z
    .strictObject({
      /**
       * 使うモデルの API 名を、使う順に並べる。名前の頭 (`gemini-`・`claude-`) で提供元を決める。
       * 各モデルは 1 回の呼び出しにつき 1 度だけ試し、失敗したら次へ回る (同じモデルでのやり直し・待ち・周回はしない)。
       * キーがない提供元のモデルは飛ばす。Gemini の無料枠の回数は、モデルごとに別。
       */
      modelOrder: ModelOrder.default([...DEFAULT_MODEL_ORDER]),
      /**
       * 段 (`select`・`facts`・`outline`・`write`・`review`) ごとのモデルの順。書いていない段は `modelOrder` を使う。
       * 既定は、文を書く段 (`write`) だけ、頭の良い Claude Sonnet 5.5 を 2 番目に入れる。
       */
      stageModelOrder: z
        .partialRecord(z.enum(LLM_STAGES), ModelOrder)
        .default(() => ({ write: [...DEFAULT_WRITE_MODEL_ORDER] })),
      /** モデルごとの thinking (Gemini)・effort (Claude) とタイムアウト。書いていないモデルは、モデルの既定と全体の既定 */
      models: z.record(z.string().min(1), ModelSettings).default({ ...DEFAULT_MODEL_SETTINGS }),
      /**
       * 段ごとに、モデルの設定 (`models`) を上書きする。段 → モデル → 設定。書いた項目だけ上書きし、
       * 書いていない項目は `models` の値のまま。既定は、文を書く段の Gemini 4 Hydrogen の thinking を `high`、タイムアウトを 180 秒にする。
       */
      stageModels: z
        .partialRecord(z.enum(LLM_STAGES), z.record(z.string().min(1), ModelSettings))
        .default(() => structuredClone(DEFAULT_STAGE_MODEL_SETTINGS)),
      /** 1 回の実行で LLM を API に実際に送る回数の上限。Gemini の無料枠は 1 日にモデルごと 20 回 */
      maxCallsPerRun: z.number().int().positive().default(DEFAULT_MAX_CALLS_PER_RUN),
      /** 1 回の実行で、1 つのモデルを呼ぶ回数の上限 */
      maxCallsPerModel: z.number().int().positive().default(DEFAULT_MAX_CALLS_PER_MODEL),
      /** 1 回の実行で、選定と台本を合わせて LLM に使える時間の上限 (ミリ秒。呼び出しと待ちを含む) */
      maxTotalMs: z.number().int().positive().default(DEFAULT_MAX_TOTAL_MS),
      /**
       * 手元の `claude -p` で、段ごとに使うモデル (`sonnet`・`haiku` などの別名か、モデルの名前)。
       * 書いていない段は、既定 (見直しだけ haiku、ほかは sonnet)。
       */
      claudeCodeModels: z.partialRecord(z.enum(LLM_STAGES), z.string().min(1)).default({}),
      /**
       * 手元の `claude -p` で、出力が検査に落ちたとき、同じモデルに誤りを添えて作り直させる回数
       * (合計は 1 + この回数)。0 なら作り直さない。
       */
      claudeCodeRetries: z.number().int().min(0).max(4).default(CLAUDE_CODE_INVALID_OUTPUT_RETRIES),
    })
    .prefault({}),
  /** 音声の合成と、タイムラインの間 (ま) */
  speech: z
    .strictObject({
      engine: z.enum(["voicevox", "aivisspeech"]).default("voicevox"),
      /** エンジンの URL。省くとエンジンの既定の URL */
      baseUrl: z.url().optional(),
      /** 話速。1 のときはエンジンの既定のまま */
      speed: z.number().positive().default(1),
      /** 抑揚 (AudioQuery の intonationScale)。1 のときはエンジンの既定のまま。聞き比べて 1.2 にした */
      intonation: z.number().positive().default(1.2),
      /**
       * 台本の `speaker` の id から声への対応。LLM には声を選ばせない。
       * 既定は VOICEVOX の青山龍星 (ノーマル、styleId 13)。2026-12-03 に確かめた。
       */
      voices: z
        .record(
          z.string().min(1),
          z.strictObject({
            /** エンジンの話者のスタイルの ID (`vf voices list` で確かめる) */
            styleId: z.number().int().nonnegative(),
            /** クレジットに書くキャラ名 */
            characterName: z.string().min(1),
            /** クレジットの文を直接指定する。null なら載せない */
            credit: z.string().min(1).nullable().optional(),
          }),
        )
        .refine((voices) => Object.keys(voices).length > 0, "声を 1 つ以上書いてください")
        .default({ narrator: { styleId: 13, characterName: "青山龍星" } }),
    })
    .prefault({}),
  /** タイムラインの間 (ミリ秒) と、Shorts の長さの目標・上限 */
  timeline: z
    .strictObject({
      lineGapMs: z.number().int().nonnegative().default(250),
      sectionGapMs: z.number().int().nonnegative().default(600),
      shortsLineGapMs: z.number().int().nonnegative().default(150),
      shortsSectionGapMs: z.number().int().nonnegative().default(400),
      /** Shorts の長さの目標。台本の生成で、節を選ぶ字数の目安 (目標 × 話す速さ) になる */
      shortsTargetMs: z.number().int().positive().default(50_000),
      /**
       * Shorts の合計の上限。超えたら、選んだ節の後ろのセリフから外す。
       * 持ち主の希望は 1 分以内。YouTube の Shorts の上限 (`SHORTS_LIMIT_MS`) を超えないよう、設定の値も検証する。
       */
      shortsMaxMs: z.number().int().positive().max(SHORTS_LIMIT_MS).default(58_000),
      /**
       * 声の話す速さ (文字/秒)。春日部つむぎ (話速 1.0) の実測のおよその値。
       * 青山龍星 (抑揚 1.2) も、同じ文で春日部つむぎとほぼ同じ速さだった (2026-12-03 に確認)。
       * 声や話速を変えたら見直す。
       */
      charsPerSecond: z.number().positive().default(5),
    })
    .refine((t) => t.shortsTargetMs <= t.shortsMaxMs, {
      message: "timeline.shortsTargetMs は shortsMaxMs 以下にしてください",
      path: ["shortsTargetMs"],
    })
    .prefault({}),
  /** 記事の本文 (GitHub Blog の RSS の全文・Qiita の API) を台本の材料に使うときの設定 */
  articleBody: z
    .strictObject({
      /** 本文の長さの上限 (文字数)。超えたら本文は使わず、要約で続ける */
      maxChars: z.number().int().positive().max(ARTICLE_BODY_MAX_CHARS_LIMIT).default(12_000),
      /** 本文を取る HTTP の呼び出し 1 回の待ちの上限 (ミリ秒) */
      timeoutMs: z.number().int().positive().default(15_000),
    })
    .prefault({}),
  /** 台本の書き方の目安 */
  script: z
    .strictObject({
      /** 1 文の長さの目安 (字数)。長い文は聞き取りにくいので、これを超えるときは 2 文に割るようプロンプトで伝える */
      sentenceChars: z.number().int().positive().default(40),
      /** 画面のテロップの字数の上限 (空白と改行を除く)。語りの要点を、これ以内に縮めて出す */
      captionChars: z.number().int().positive().default(24),
      /** サムネイルの文字の目安 (字数)。プロンプトで伝える */
      thumbnailChars: z.number().int().positive().default(15),
      /** サムネイルの文字の上限 (字数)。台本の検査で、これを超えると作り直す */
      thumbnailMaxChars: z.number().int().positive().default(18),
      /**
       * 語れる材料 (説明・抜粋・リリースの注記・記事の本文・メモの本文) の合計の下限 (字数)。
       * これより少ない題材は、LLM を呼ばずに台本の段で止める (中身のない台本になるため)。0 で検査しない。初めの値で、使いながら見直す。
       */
      minMaterialChars: z.number().int().nonnegative().default(1000),
    })
    .refine((script) => script.thumbnailChars <= script.thumbnailMaxChars, {
      message: "script.thumbnailChars は thumbnailMaxChars 以下にしてください",
      path: ["thumbnailChars"],
    })
    .prefault({}),
  /** 手元のメモ (待ち行列) から題材の候補にするときの設定 */
  inbox: z
    .strictObject({
      /** 1 回の選定で候補にする URL の数の上限 (足した順に)。公開の情報を取る HTTP の数になる */
      maxCandidates: z.number().int().positive().max(50).default(10),
    })
    .prefault({}),
  /** 描画のテーマの id (描画の側が持つテーマから選ぶ) */
  theme: z.string().min(1).default("dark"),
  /** BGM。既定は無し */
  bgm: z
    .strictObject({
      enabled: z.boolean().default(false),
      /** `render-input/bgm/` に置くファイル名。回して使う */
      files: z.array(z.string().min(1)).default([]),
    })
    .refine((bgm) => !bgm.enabled || bgm.files.length > 0, {
      message: "enabled のときは files に 1 つ以上のファイルを書いてください",
    })
    .prefault({}),
  /** 効果音。場面の動き (Shorts) に合わせて鳴らす。既定は有効 */
  sfx: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** 基準の音量 (0〜1)。語りを 1 としたときの大きさ */
      volume: z.number().min(0).max(1).default(0.25),
      /** 語りが鳴っている間に、音量へ掛ける割合 (0〜1) */
      duck: z.number().min(0).max(1).default(0.5),
    })
    .prefault({}),
});
export type Config = z.infer<typeof Config>;

/** 読み込み済みの値 (JSON など) を検査し、既定値を補う。 */
export function parseConfig(raw: unknown): Config {
  const result = Config.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `- ${issue.path.join(".") || "(全体)"}: ${issue.message}`,
    );
    throw new ConfigError(`設定が正しくありません\n${lines.join("\n")}`);
  }
  return result.data;
}

/** JSON の設定ファイルを読む。ファイルがない・JSON でないときも `ConfigError`。 */
export async function loadConfig(path: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw new ConfigError(`設定ファイルを読めません: ${path}`, { cause: error });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`設定ファイルが JSON ではありません: ${path}`, { cause: error });
  }
  return parseConfig(raw);
}

const FORMAT_VALUES = ["landscape", "shorts"] as const;

/**
 * 環境変数 `VF_FORMATS` (例: `landscape,shorts`) で、作る形式を上書きする。
 * 空または未設定なら設定のまま。知らない形式や空の要素はエラー (黙って無視しない)。
 */
export function applyFormatsOverride(config: Config, value: string | undefined): Config {
  if (value === undefined || value.trim() === "") return config;
  const formats: Config["formats"] = [];
  for (const raw of value.split(",")) {
    const item = raw.trim();
    if (!(FORMAT_VALUES as readonly string[]).includes(item)) {
      throw new ConfigError(
        `VF_FORMATS に指定できない形式です: ${JSON.stringify(item)} (${FORMAT_VALUES.join(", ")} をコンマで区切る)`,
      );
    }
    if (!formats.includes(item as Config["formats"][number])) {
      formats.push(item as Config["formats"][number]);
    }
  }
  return { ...config, formats };
}

/** Shorts で話す字数の目安 (つかみ・締めを含む)。目標の長さ × 話す速さ。 */
export function shortsTargetChars(timeline: {
  shortsTargetMs: number;
  charsPerSecond: number;
}): number {
  return Math.round((timeline.shortsTargetMs / 1000) * timeline.charsPerSecond);
}
