import { DEFAULT_PRIORITY, type PronunciationEntry, type WordType } from "./schema.js";

/**
 * VOICEVOX ENGINE と AivisSpeech Engine のユーザー辞書の API。
 * 確かめた日: 2026-11-30 (両エンジンの公開ソースのルーターとモデル)。
 *
 * - `GET /user_dict`: `{ <uuid>: 単語 }`。AivisSpeech は既定で VOICEVOX と同じ形 (互換の形) を返す
 * - `POST /user_dict_word`: クエリに `surface`・`pronunciation`・`accent_type`・`word_type`・`priority`。UUID を返す
 *   (AivisSpeech は同じ項目をリストで受け取るが、1 つだけ渡せば VOICEVOX と同じに使える)
 * - `DELETE /user_dict_word/{uuid}`: 204
 * - `word_type` は両方が受け付ける 5 つだけを使う。エンジンは表記の英数字を全角に直して持つ
 */

/** エンジンのユーザー辞書の、読み出しで使う項目。 */
interface EngineWord {
  surface: string;
  priority: number;
  part_of_speech: string;
  part_of_speech_detail_1: string;
  pronunciation: string;
  accent_type: number;
}

export interface UserDictClientOptions {
  /** 例: `http://127.0.0.1:50021` (VOICEVOX)、`http://127.0.0.1:10101` (AivisSpeech) */
  baseUrl: string;
  fetch?: typeof fetch;
}

export interface UserDictClient {
  /** 今のユーザー辞書。退避に使う。 */
  getUserDict(): Promise<PronunciationEntry[]>;
  /** ユーザー辞書を丸ごと入れ替える。`mode: "dict"` の語だけを入れる。 */
  replaceUserDict(entries: readonly PronunciationEntry[]): Promise<void>;
}

function wordTypeOf(word: EngineWord): WordType {
  if (word.part_of_speech === "動詞") return "VERB";
  if (word.part_of_speech === "形容詞") return "ADJECTIVE";
  if (word.part_of_speech_detail_1 === "接尾") return "SUFFIX";
  if (word.part_of_speech_detail_1 === "固有名詞") return "PROPER_NOUN";
  return "COMMON_NOUN";
}

export function createUserDictClient(options: UserDictClientOptions): UserDictClient {
  const base = options.baseUrl.replace(/\/+$/u, "");
  const doFetch = options.fetch ?? fetch;

  async function call(method: string, path: string, query?: URLSearchParams): Promise<Response> {
    const url = `${base}${path}${query ? `?${query.toString()}` : ""}`;
    const response = await doFetch(url, { method });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(
        `ユーザー辞書の API が失敗しました: ${method} ${path} ${response.status} ${detail}`,
      );
    }
    return response;
  }

  async function readWords(): Promise<Map<string, EngineWord>> {
    const response = await call("GET", "/user_dict");
    return new Map(Object.entries((await response.json()) as Record<string, EngineWord>));
  }

  return {
    async getUserDict() {
      const words = await readWords();
      return [...words.values()].map((word) => ({
        // エンジンは英数字を全角にして返すので、半角に戻す
        surface: word.surface.normalize("NFKC"),
        reading: word.pronunciation,
        accentType: word.accent_type,
        wordType: wordTypeOf(word),
        priority: word.priority,
        mode: "dict" as const,
      }));
    },

    async replaceUserDict(entries) {
      const words = await readWords();
      for (const uuid of words.keys()) {
        await call("DELETE", `/user_dict_word/${encodeURIComponent(uuid)}`);
      }
      for (const entry of entries) {
        if (entry.mode !== "dict") continue;
        const query = new URLSearchParams({
          surface: entry.surface,
          pronunciation: entry.reading,
          accent_type: String(entry.accentType ?? 0),
          word_type: entry.wordType,
          priority: String(entry.priority ?? DEFAULT_PRIORITY),
        });
        await call("POST", "/user_dict_word", query);
      }
    },
  };
}
