import type { PronunciationEntry } from "./schema.js";
import type { UserDictClient } from "./engine.js";

/**
 * エンジンのユーザー辞書を `entries` に入れ替えて `run` を動かし、終わったら (失敗しても) 元に戻す。
 * 元に戻せなかったときは、`run` の失敗があればそれも含めたエラーにする。
 */
export async function withUserDictionary<T>(
  userDict: UserDictClient,
  entries: readonly PronunciationEntry[],
  run: () => Promise<T>,
): Promise<T> {
  const backup = await userDict.getUserDict();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  try {
    await userDict.replaceUserDict(entries);
    result = await run();
  } catch (error) {
    failed = true;
    failure = error;
  }
  try {
    await userDict.replaceUserDict(backup);
  } catch (restoreError) {
    throw new Error(
      `ユーザー辞書を元に戻せませんでした` + (failed ? ` (その前の失敗: ${String(failure)})` : ""),
      { cause: restoreError },
    );
  }
  if (failed) throw failure;
  return result as T;
}
