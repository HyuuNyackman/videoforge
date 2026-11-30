import { silentWav } from "./wav.js";

export interface MockEngineCall {
  method: string;
  url: URL;
  body: string | undefined;
}

export interface MockEngineOptions {
  /** `/speakers` の応答 */
  speakers?: unknown;
  /** ユーザー辞書の最初の中身 (`{ uuid: 単語 }`) */
  userDict?: Record<string, Record<string, unknown>>;
  /** 合成の応答の WAV の長さ (ミリ秒) */
  wavMs?: number;
  /** `METHOD /path` の `at` 回目 (1 始まり。既定は 1) だけ 500 を返す。`always` なら以降もずっと */
  failOn?: { call: string; at?: number; always?: boolean };
}

export const MOCK_SPEAKERS = [
  {
    name: "テスト話者",
    speaker_uuid: "uuid-1",
    styles: [
      { name: "ノーマル", id: 1, type: "talk" },
      { name: "あまあま", id: 2, type: "streaming_talk" },
      { name: "うた", id: 3000, type: "sing" },
      { name: "ハミング", id: 3001, type: "frame_decode" },
    ],
  },
];

/**
 * VOICEVOX 互換のエンジンの、テスト用の偽物。ユーザー辞書は状態を持つので、
 * 削除と追加が辞書に反映される (復元のテストで使う)。
 */
export function mockEngine(options: MockEngineOptions = {}) {
  const calls: MockEngineCall[] = [];
  const userDict = new Map(Object.entries(options.userDict ?? {}));
  const counts = new Map<string, number>();
  let added = 0;
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ method, url, body });
    const key = `${method} ${url.pathname}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const fail = options.failOn;
    if (fail?.call === key) {
      const n = counts.get(key)!;
      if (fail.always === true ? n >= (fail.at ?? 1) : n === (fail.at ?? 1)) {
        return new Response("boom", { status: 500 });
      }
    }
    if (key === "GET /version") return Response.json("0.0.0-test");
    if (key === "GET /speakers") return Response.json(options.speakers ?? MOCK_SPEAKERS);
    if (key === "POST /audio_query") {
      return Response.json({ speedScale: 1, text: url.searchParams.get("text") });
    }
    if (key === "POST /synthesis") return new Response(silentWav(options.wavMs ?? 2000));
    if (key === "GET /user_dict") return Response.json(Object.fromEntries(userDict));
    if (key === "POST /user_dict_word") {
      const uuid = `new-${++added}`;
      userDict.set(uuid, {
        surface: url.searchParams.get("surface"),
        pronunciation: url.searchParams.get("pronunciation"),
        accent_type: Number(url.searchParams.get("accent_type")),
        priority: Number(url.searchParams.get("priority")),
        part_of_speech: "名詞",
        part_of_speech_detail_1: "固有名詞",
      });
      return Response.json(uuid);
    }
    if (method === "DELETE" && url.pathname.startsWith("/user_dict_word/")) {
      userDict.delete(decodeURIComponent(url.pathname.split("/").pop()!));
      return new Response(null, { status: 204 });
    }
    return new Response("not found", { status: 404 });
  };
  return {
    calls,
    fetch: fetchMock,
    /** 今のユーザー辞書の表記の一覧 */
    surfaces: () => [...userDict.values()].map((w) => String(w.surface)),
  };
}
