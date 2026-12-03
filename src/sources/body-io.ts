// 記事の本文を取る処理で共有する型と、応答を読む道具。
import type { PagePolicy } from "./page/policy.js";

/** 本文を取るときの外への出口と上限 */
export interface ArticleBodyContext {
  fetch: typeof fetch;
  /** 本文の長さの上限 (文字数) */
  maxChars: number;
  /** HTTP の呼び出し 1 回の待ちの上限 (ミリ秒) */
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  /** 応答を読むバイト数の上限 (メモリを守る)。省くと `MAX_RESPONSE_BYTES` */
  maxBytes?: number | undefined;
  /** 記事のページを取るときの決まり。なければ、ページは取らない */
  pagePolicy?: (() => Promise<PagePolicy>) | undefined;
  /** `Crawl-delay` の待ち。テストで差し替える */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

/** 応答を読むバイト数の既定の上限 */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

/** 取った本文と、切ったかどうか。`originalChars` は切る前の文字数。 */
export interface ArticleBody {
  text: string;
  originalChars: number;
  truncated: boolean;
}

/** 本文を取れなかった。メッセージに本文は入れない (理由だけ)。 */
export class ArticleBodyError extends Error {
  override name = "ArticleBodyError";
}

export function signalFor(ctx: ArticleBodyContext): AbortSignal {
  const timeout = AbortSignal.timeout(ctx.timeoutMs);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

/** 応答の本文を、バイト数の上限まででテキストにする。超えたら例外 (本文は含めない)。 */
export async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ArticleBodyError(`応答が大きすぎます (上限 ${maxBytes} バイト)`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ArticleBodyError(`応答が大きすぎます (上限 ${maxBytes} バイト)`);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** 決まりにより、記事のページを取らなかった。`rule` は、どの決まりかを表す短い名前 (URL は含まない)。 */
export class ArticleBodySkipped extends Error {
  override name = "ArticleBodySkipped";
  constructor(readonly rule: string) {
    super(`決まり (${rule}) により、記事のページは取りません`);
  }
}
