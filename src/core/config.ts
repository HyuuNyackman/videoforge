import { readFile } from "node:fs/promises";
import { z } from "zod";

/** 設定の値が足りない、または型が違うときのエラー。 */
export class ConfigError extends Error {
  override name = "ConfigError";
}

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
