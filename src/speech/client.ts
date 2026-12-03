/**
 * VOICEVOX 互換の HTTP API のクライアント。VOICEVOX ENGINE と AivisSpeech Engine の両方に使う。
 * 本番の音声の段階と、声の試聴の道具が共有する。
 * 確かめた日: 2026-11-30 (両エンジンの README と公開ソースの API。
 * `GET /version`・`GET /speakers`・`POST /audio_query`・`POST /synthesis`)。
 * AudioQuery の `speedScale`・`intonationScale` (既定は 1.0) は、VOICEVOX ENGINE 0.26.2 の
 * `/openapi.json` で確かめた (2026-12-03)。
 */

export type EngineId = "voicevox" | "aivisspeech";

export interface EngineInfo {
  id: EngineId;
  label: string;
  defaultUrl: string;
  /** 公式の CPU 版の Docker イメージ (タグは付けない) */
  dockerImage: string;
  /** 公式のアプリで動かしたときの案内 */
  appHint: string;
}

export const ENGINES: Record<EngineId, EngineInfo> = {
  voicevox: {
    id: "voicevox",
    label: "VOICEVOX",
    defaultUrl: "http://127.0.0.1:50021",
    dockerImage: "voicevox/voicevox_engine",
    appHint: "VOICEVOX のアプリを起動する (エンジンがポート 50021 で動く)",
  },
  aivisspeech: {
    id: "aivisspeech",
    label: "AivisSpeech",
    defaultUrl: "http://127.0.0.1:10101",
    dockerImage: "ghcr.io/aivis-project/aivisspeech-engine",
    appHint: "AivisSpeech のアプリを起動する (エンジンがポート 10101 で動く)",
  },
};

export function isEngineId(value: string): value is EngineId {
  return value === "voicevox" || value === "aivisspeech";
}

/** エンジンに届かない、または応答が正しくない。 */
export class EngineUnavailableError extends Error {
  override name = "EngineUnavailableError";
  constructor(
    readonly baseUrl: string,
    cause: unknown,
  ) {
    super(`エンジンに接続できません: ${baseUrl}`, { cause });
  }
}

/** 話者のスタイル (合成で指定する声の単位)。 */
export interface Voice {
  speakerName: string;
  speakerUuid: string;
  styleName: string;
  /** 合成のクエリの `speaker` に渡す ID */
  styleId: number;
}

export interface SynthesizeRequest {
  text: string;
  styleId: number;
  /** 話速 (既定 1.0)。1.0 のときはエンジンの既定のまま */
  speedScale?: number;
  /** 抑揚 (既定 1.0)。1.0 のときはエンジンの既定のまま */
  intonationScale?: number;
}

export interface SpeechEngineClient {
  readonly baseUrl: string;
  /** エンジンの版。動いていなければ `EngineUnavailableError`。 */
  health(): Promise<string>;
  listVoices(): Promise<Voice[]>;
  synthesize(request: SynthesizeRequest): Promise<Uint8Array>;
}

interface SpeakerPayload {
  name: string;
  speaker_uuid: string;
  styles: { name: string; id: number; type?: string }[];
}

export function createSpeechEngineClient(options: {
  baseUrl: string;
  fetch?: typeof fetch | undefined;
}): SpeechEngineClient {
  const baseUrl = options.baseUrl.replace(/\/+$/u, "");
  const doFetch = options.fetch ?? fetch;

  async function request(method: string, path: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, { method, ...init });
    } catch (error) {
      throw new EngineUnavailableError(baseUrl, error);
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(
        `エンジンの API が失敗しました: ${method} ${path} ${response.status} ${detail}`,
      );
    }
    return response;
  }

  return {
    baseUrl,

    async health() {
      const version = await (await request("GET", "/version")).text();
      return version.replace(/^"|"$/gu, "");
    },

    async listVoices() {
      const speakers = (await (await request("GET", "/speakers")).json()) as SpeakerPayload[];
      return speakers.flatMap((speaker) =>
        speaker.styles
          // 歌のスタイル (sing・frame_decode など) は読み上げに使えないので除く。
          // 読み上げは `talk` と `streaming_talk` (0.26 で確認)。`type` がない版は全部が読み上げ
          .filter((style) => style.type === undefined || style.type.endsWith("talk"))
          .map((style) => ({
            speakerName: speaker.name,
            speakerUuid: speaker.speaker_uuid,
            styleName: style.name,
            styleId: style.id,
          })),
      );
    },

    async synthesize({ text, styleId, speedScale, intonationScale }) {
      const speaker = String(styleId);
      const query = (await (
        await request("POST", `/audio_query?${new URLSearchParams({ text, speaker })}`)
      ).json()) as Record<string, unknown>;
      if (speedScale !== undefined && speedScale !== 1) query.speedScale = speedScale;
      if (intonationScale !== undefined && intonationScale !== 1) {
        query.intonationScale = intonationScale;
      }
      const synth = await request("POST", `/synthesis?${new URLSearchParams({ speaker })}`, {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(query),
      });
      return new Uint8Array(await synth.arrayBuffer());
    },
  };
}

/** `/version` が答えるまで待つ。Docker で起動した直後に使う。 */
export async function waitReady(
  baseUrl: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  const client = createSpeechEngineClient({ baseUrl, fetch: fetchImpl });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await client.health();
      return;
    } catch {
      // まだ起動中
    }
    if (Date.now() > deadline) {
      throw new Error(`エンジンが ${timeoutMs} ms 以内に起動しませんでした: ${baseUrl}`);
    }
    await sleep(500);
  }
}
