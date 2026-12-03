import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chooseBgm, type BgmSettings } from "./bgm.js";
import { chooseSfx, type SfxSettings } from "./sfx.js";
import { audioLineIds, RenderInput } from "./schema.js";

/**
 * `render-input/` を読み、スキーマと、音声・BGM のファイルがあることを確かめる。
 * 不足があれば、すべて並べたエラーを投げる。
 * `bgm` (設定) を渡すと、BGM はその設定で決める (無効なら、入力に書いてあっても使わない)。
 * 渡さないと、入力の BGM の指定に従う。選んだ曲のファイルは `bgm/` に要る。
 * `sfx` (設定) も同じで、渡すと効果音はその設定で決める (無効なら、入力に書いてあっても使わない)。
 */
export async function loadRenderInput(
  dir: string,
  bgm?: BgmSettings,
  sfx?: SfxSettings,
): Promise<RenderInput> {
  let raw: string;
  try {
    raw = await readFile(join(dir, "render-input.json"), "utf8");
  } catch {
    throw new Error(`render-input.json を読めません: ${dir}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("render-input.json が JSON として読めません");
  }
  const parsed = RenderInput.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(根)"}: ${i.message}`);
    throw new Error(`render-input.json が不正です:\n${issues.join("\n")}`);
  }
  const input: RenderInput = parsed.data;
  if (bgm) {
    const chosen = chooseBgm(bgm, input.topic.title);
    if (chosen) input.bgm = chosen;
    else delete input.bgm;
  }
  if (sfx) {
    const chosen = chooseSfx(sfx);
    if (chosen) input.sfx = chosen;
    else delete input.sfx;
  }

  const wanted = audioLineIds(input).map((id) => join("audio", `${id}.wav`));
  if (input.bgm) wanted.push(join("bgm", input.bgm.file));
  const missing: string[] = [];
  for (const file of wanted) {
    try {
      await access(join(dir, file));
    } catch {
      missing.push(file);
    }
  }
  if (missing.length > 0) throw new Error(`入力のファイルがありません: ${missing.join(", ")}`);
  return input;
}
