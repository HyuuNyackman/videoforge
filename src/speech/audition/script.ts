import { readFile } from "node:fs/promises";
import { z } from "zod";

export const DEFAULT_AUDITION_SCRIPT = "fixtures/audition/default.json";

export const AuditionSentence = z.strictObject({
  /** ファイル名に使う ID (英数字・`_`・`-`) */
  id: z.string().regex(/^[A-Za-z0-9_-]+$/u, "id は英数字・_・- だけにしてください"),
  text: z.string().min(1),
});
export type AuditionSentence = z.infer<typeof AuditionSentence>;

export const AuditionScript = z
  .strictObject({
    version: z.literal(1),
    sentences: z.array(AuditionSentence).min(1),
  })
  .refine((script) => new Set(script.sentences.map((s) => s.id)).size === script.sentences.length, {
    message: "文の id が重なっています",
  });
export type AuditionScript = z.infer<typeof AuditionScript>;

/** 試聴用の台本のファイルを読んで検査する。 */
export async function loadAuditionScript(path: string): Promise<AuditionSentence[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`試聴用の台本を読めません: ${path}`, { cause: error });
  }
  const result = AuditionScript.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `- ${i.path.join(".") || "(全体)"}: ${i.message}`);
    throw new Error(`試聴用の台本が正しくありません: ${path}\n${lines.join("\n")}`);
  }
  return result.data.sentences;
}
