import { LLM_TIMEOUT_MS } from "./models.js";
import { LlmError, type FetchFn } from "./types.js";

/** JSON を POST して JSON を受け取る。失敗は `LlmError` (キーは本文にもメッセージにも含めない)。 */
export async function postJson(
  label: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchFn: FetchFn,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
  } catch (error) {
    throw new LlmError(`${label}: 通信に失敗しました`, { cause: error });
  }
  const text = await response.text();
  if (!response.ok) {
    throw new LlmError(`${label}: HTTP ${response.status} ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new LlmError(`${label}: 応答が JSON ではありません`, { cause: error });
  }
}
