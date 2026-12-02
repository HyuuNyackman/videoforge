import { LLM_TIMEOUT_MS } from "./models.js";
import { classifyQuota429 } from "./quota.js";
import { isRetryableStatus, LlmError, type FetchFn } from "./types.js";

/** JSON を POST して JSON を受け取る。失敗は `LlmError` (キーは本文にもメッセージにも含めない)。 */
export async function postJson(
  label: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchFn: FetchFn,
  timeoutMs: number = LLM_TIMEOUT_MS,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new LlmError(`${label}: 通信に失敗しました`, { cause: error, retryable: true });
  }
  const text = await response.text();
  if (!response.ok) {
    // 429 は本文を全部読んで、1 日の使い切りか 1 分あたりの上限かを見分ける (メッセージには 200 字までしか出さない)
    const quota = response.status === 429 ? classifyQuota429(text) : undefined;
    throw new LlmError(`${label}: HTTP ${response.status} ${text.slice(0, 200)}`, {
      status: response.status,
      retryable: quota ? quota.kind === "rate" : isRetryableStatus(response.status),
      ...(quota ? { quota: quota.kind } : {}),
      ...(quota?.retryDelayMs !== undefined ? { retryDelayMs: quota.retryDelayMs } : {}),
    });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new LlmError(`${label}: 応答が JSON ではありません`, { cause: error });
  }
}
