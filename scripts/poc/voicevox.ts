import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// 公式の CPU 版の Docker イメージ。版を固定する (2026-11-30 に Docker Hub のタグで確認)。
export const VOICEVOX_IMAGE = "voicevox/voicevox_engine:cpu-0.26.2";
/** 話者 (スタイル) の ID。計測では声の違いは見ないので、先頭の 1 つに固定する */
export const VOICEVOX_SPEAKER = 3;
const CONTAINER = "videoforge-poc-voicevox";
const PORT = 50021;

type Fetch = typeof fetch;

/** VOICEVOX ENGINE の HTTP API で、文から WAV を作る。 */
export async function synthesize(
  baseUrl: string,
  text: string,
  speaker: number,
  fetchImpl: Fetch = fetch,
): Promise<Uint8Array> {
  const queryRes = await fetchImpl(
    `${baseUrl}/audio_query?${new URLSearchParams({ text, speaker: String(speaker) })}`,
    { method: "POST" },
  );
  if (!queryRes.ok) throw new Error(`audio_query が失敗しました: ${queryRes.status}`);
  const synthRes = await fetchImpl(
    `${baseUrl}/synthesis?${new URLSearchParams({ speaker: String(speaker) })}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await queryRes.json()),
    },
  );
  if (!synthRes.ok) throw new Error(`synthesis が失敗しました: ${synthRes.status}`);
  return new Uint8Array(await synthRes.arrayBuffer());
}

/** `/version` が答えるまで待つ。 */
export async function waitReady(
  baseUrl: string,
  timeoutMs: number,
  fetchImpl: Fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if ((await fetchImpl(`${baseUrl}/version`)).ok) return;
    } catch {
      // まだ起動中
    }
    if (Date.now() > deadline)
      throw new Error(`VOICEVOX が ${timeoutMs} ms 以内に起動しませんでした`);
    await sleep(500);
  }
}

export interface DockerEngine {
  baseUrl: string;
  container: string;
  pullMs: number;
  startMs: number;
  stop: () => Promise<void>;
}

/** イメージを取得し (時間を測る)、コンテナを起動して、答えるまで待つ。 */
export async function startDockerEngine(options: {
  image: string;
  cpus: number | null;
  log: (message: string) => void;
}): Promise<DockerEngine> {
  const { image, cpus, log } = options;
  const clock = () => performance.now();
  log(`イメージを取得します: ${image}`);
  const pullStart = clock();
  await run("docker", ["pull", "--quiet", image]);
  const pullMs = Math.round(clock() - pullStart);

  await run("docker", ["rm", "-f", CONTAINER]).catch(() => {});
  const startAt = clock();
  const args = ["run", "-d", "--rm", "--name", CONTAINER, "-p", `127.0.0.1:${PORT}:50021`];
  if (cpus !== null) args.push("--cpus", String(cpus));
  await run("docker", [...args, image]);
  const baseUrl = `http://127.0.0.1:${PORT}`;
  const stop = async () => {
    await run("docker", ["stop", CONTAINER]).catch(() => {});
  };
  try {
    await waitReady(baseUrl, 180_000);
  } catch (error) {
    await stop();
    throw error;
  }
  return { baseUrl, container: CONTAINER, pullMs, startMs: Math.round(clock() - startAt), stop };
}
