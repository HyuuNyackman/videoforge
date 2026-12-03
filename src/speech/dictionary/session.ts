import type { PronunciationEntry } from "./schema.js";
import type { UserDictClient } from "./engine.js";

/**
 * エンジンのユーザー辞書を `entries` に入れ替えて `run` を動かし、終わったら (失敗しても) 元に戻す。

 * `onSetupError` を渡すと、登録の失敗は警告にとどめ、辞書なしのまま `run` を続ける。
 * 元に戻せなかったときは、`run` の失敗があればそれも含めたエラーにする。
 */
export async function withUserDictionary<T>(
  userDict: UserDictClient,
  entries: readonly PronunciationEntry[],
  run: () => Promise<T>,
  options: {
    /** 辞書の退避と登録に失敗したときに呼ぶ。渡すと、失敗は警告にとどめて `run` を続ける */
    onSetupError?: (error: unknown) => void;
  } = {},
): Promise<T> {
  let backup: PronunciationEntry[];
  try {
    backup = await userDict.getUserDict();
  } catch (error) {
    if (options.onSetupError === undefined) throw error;
    options.onSetupError(error);
    return run();
  }
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  try {
    try {
      await userDict.replaceUserDict(entries);
    } catch (error) {
      if (options.onSetupError === undefined) throw error;
      options.onSetupError(error);
    }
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
