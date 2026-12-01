import { LLM_TIMEOUT_MS } from "./models.js";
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
    throw new LlmError(`${label}: HTTP ${response.status} ${text.slice(0, 200)}`, {
      status: response.status,
      retryable: isRetryableStatus(response.status),
    });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new LlmError(`${label}: 応答が JSON ではありません`, { cause: error });
  }
}
