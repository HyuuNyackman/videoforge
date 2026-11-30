// テスト用の YouTube の代役。本物の API には繋がない。
export interface FakeOptions {
  /** 最初の PUT を何バイトで切って、通信の失敗にするか (なければ失敗しない) */
  dropFirstPutAfter?: number;
  /** `videos.list` が返す公開の状態 */
  privacyStatus?: string;
  /** `videos.list` の HTTP ステータス */
  listStatus?: number;
  /** アップロードのセッションが切れている */
  sessionExpired?: boolean;
}

export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
}

export function createFakeYouTube(options: FakeOptions = {}) {
  const calls: Call[] = [];
  let received = 0;
  let putCount = 0;
  const videoId = "VIDEO1";

  const fetchFn = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ method, url, headers, body });

    if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) {
      return new Response(null, {
        status: 200,
        headers: { Location: "https://upload.example.test/session-1" },
      });
    }
    if (url.startsWith("https://upload.example.test/")) {
      if (options.sessionExpired) return new Response(null, { status: 404 });
      if (headers["content-range"]?.startsWith("bytes */")) {
        return received > 0
          ? new Response(null, { status: 308, headers: { Range: `bytes=0-${received - 1}` } })
          : new Response(null, { status: 308 });
      }
      putCount += 1;
      const chunk = init.body as Uint8Array;
      if (putCount === 1 && options.dropFirstPutAfter !== undefined) {
        received = options.dropFirstPutAfter;
        throw new TypeError("fetch failed");
      }
      received += chunk.byteLength;
      return new Response(JSON.stringify({ id: videoId }), { status: 201 });
    }
    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos")) {
      const status = options.listStatus ?? 200;
      if (status !== 200) return new Response("{}", { status });
      return new Response(
        JSON.stringify({
          items: [{ status: { privacyStatus: options.privacyStatus ?? "private" } }],
        }),
        { status: 200 },
      );
    }
    return new Response("unexpected", { status: 500 });
  };
  return { fetch: fetchFn as typeof fetch, calls, videoId };
}
