import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import {
  DEFAULT_AUDITION_SCRIPT,
  DEFAULT_DICTIONARY_PATH,
  ENGINES,
  EngineUnavailableError,
  auditionTimestamp,
  createSpeechEngineClient,
  createUserDictClient,
  isEngineId,
  loadAuditionScript,
  loadPronunciationDictionary,
  machineInfo,
  renderCsv,
  renderHtml,
  runAudition,
  type AuditionSentence,
  type AuditionTarget,
  type DictChoice,
  type EngineId,
  type SpeechEngineClient,
  type Voice,
} from "../speech/index.js";

export const VOICES_USAGE = `  vf voices list [--engine voicevox|aivisspeech]
    エンジンの話者とスタイル (ID) の一覧を出す。--engine を省くと、動いているエンジンすべて
  vf voices audition --voices <ID,ID,... | all> [--engines voicevox,aivisspeech] [--text "<文>" | --script <パス>]
                     [--dict on|off|both] [--speed 1.0] [--repeat 1] [--out audition/<日時>]
    声を聞き比べる WAV と results.csv・index.html を出す (既定: --engines voicevox、--dict both、
    台本は ${DEFAULT_AUDITION_SCRIPT})。ユーザー辞書は始めに退避し、終わったら元に戻す
  vf voices say "<文>" --engine voicevox|aivisspeech --voice <ID> [--dict on|off|both]
    1 文だけ合成して聞き比べる (辞書を直しながら確かめる)
  共通: --voicevox-url / --aivisspeech-url でエンジンの URL を変える
        (既定 ${ENGINES.voicevox.defaultUrl} と ${ENGINES.aivisspeech.defaultUrl})
        --dictionary <パス> は辞書のファイル (既定 ${DEFAULT_DICTIONARY_PATH})`;

export interface VoicesOptions {
  engine?: string | undefined;
  engines?: string | undefined;
  voices?: string | undefined;
  voice?: string | undefined;
  text?: string | undefined;
  script?: string | undefined;
  dict?: string | undefined;
  dictionary?: string | undefined;
  speed?: string | undefined;
  repeat?: string | undefined;
  out?: string | undefined;
  voicevoxUrl?: string | undefined;
  aivisspeechUrl?: string | undefined;
  fetch?: typeof fetch | undefined;
  now: () => Date;
  log: (message: string) => void;
}

/** 引数の誤り (使い方を出して終了コード 2 にする)。 */
class UsageError extends Error {
  override name = "UsageError";
}

/** エンジンが動いていないときの案内。起動の方法を出す。 */
export function formatEngineDown(engine: EngineId, baseUrl: string): string {
  const info = ENGINES[engine];
  const port = new URL(baseUrl).port;
  return [
    `${info.label} のエンジンに接続できません: ${baseUrl}`,
    "エンジンを起動してから、もう一度実行してください。",
    `  Docker: docker run --rm -p ${port}:${port} ${info.dockerImage}:cpu-latest`,
    `  アプリ: ${info.appHint}`,
    "  別の URL で動かしているときは --voicevox-url / --aivisspeech-url で指定します。詳しくは README の「声の試聴」を見てください。",
  ].join("\n");
}

function engineUrl(engine: EngineId, options: VoicesOptions): string {
  const given = engine === "voicevox" ? options.voicevoxUrl : options.aivisspeechUrl;
  return given ?? ENGINES[engine].defaultUrl;
}

function parseEngines(text: string): EngineId[] {
  const ids = text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  if (ids.length === 0) throw new UsageError("--engines が空です");
  const engines: EngineId[] = [];
  for (const id of ids) {
    if (!isEngineId(id)) throw new UsageError(`不明なエンジンです: ${id} (voicevox, aivisspeech)`);
    if (!engines.includes(id)) engines.push(id);
  }
  return engines;
}

function parsePositive(label: string, text: string | undefined, fallback: number, integer = false) {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
    throw new UsageError(`${label} は正の${integer ? "整数" : "数"}にしてください: ${text}`);
  }
  return value;
}

function parseDict(text: string | undefined): DictChoice {
  if (text === undefined) return "both";
  if (text === "on" || text === "off" || text === "both") return text;
  throw new UsageError(`--dict は on・off・both のどれかです: ${text}`);
}

interface Connected {
  engine: EngineId;
  client: SpeechEngineClient;
  voices: Voice[];
}

/** 起動の確認 (`/version`) をしてから、話者の一覧を読む。動いていなければ案内つきで止まる。 */
async function connect(engine: EngineId, options: VoicesOptions): Promise<Connected> {
  const url = engineUrl(engine, options);
  const client = createSpeechEngineClient({ baseUrl: url, fetch: options.fetch ?? fetch });
  try {
    await client.health();
    return { engine, client, voices: await client.listVoices() };
  } catch (error) {
    if (error instanceof EngineUnavailableError) {
      throw new Error(formatEngineDown(engine, url), { cause: error });
    }
    throw error;
  }
}

async function list(options: VoicesOptions): Promise<number> {
  const explicit = options.engine !== undefined;
  const engines = explicit ? parseEngines(options.engine!) : (["voicevox", "aivisspeech"] as const);
  const lines: string[] = [];
  let reached = 0;
  for (const engine of engines) {
    try {
      const { voices } = await connect(engine, options);
      reached++;
      for (const v of voices) {
        lines.push(`${engine}\t${v.styleId}\t${v.speakerName}\t${v.styleName}`);
      }
    } catch (error) {
      if (explicit) throw error;
      options.log(
        `(${ENGINES[engine].label} は動いていないので飛ばします: ${engineUrl(engine, options)})`,
      );
    }
  }
  if (reached === 0) {
    throw new Error(
      `動いているエンジンがありません。\n${engines.map((e) => formatEngineDown(e, engineUrl(e, options))).join("\n\n")}`,
    );
  }
  options.log(["engine\tid\tspeaker\tstyle", ...lines].join("\n"));
  return 0;
}

function selectVoices(connected: Connected[], spec: string): Map<EngineId, Voice[]> {
  const picked = new Map<EngineId, Voice[]>();
  if (spec === "all") {
    for (const c of connected) picked.set(c.engine, c.voices);
    return picked;
  }
  const ids = spec
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const missing: string[] = [];
  for (const raw of ids) {
    const id = Number(raw);
    const hits = connected.flatMap((c) =>
      c.voices.filter((v) => v.styleId === id).map((v) => [c.engine, v] as const),
    );
    if (!Number.isInteger(id) || hits.length === 0) {
      missing.push(raw);
      continue;
    }
    for (const [engine, voice] of hits) picked.set(engine, [...(picked.get(engine) ?? []), voice]);
  }
  if (missing.length > 0) {
    throw new UsageError(
      `選んだエンジンにない声の ID です: ${missing.join(", ")} (vf voices list で確かめる)`,
    );
  }
  return picked;
}

async function audition(
  connected: Connected[],
  sentences: AuditionSentence[],
  voicesSpec: string,
  options: VoicesOptions,
): Promise<number> {
  const dict = parseDict(options.dict);
  const speed = parsePositive("--speed", options.speed, 1);
  const repeat = parsePositive("--repeat", options.repeat, 1, true);
  const picked = selectVoices(connected, voicesSpec);
  const { entries } = await loadPronunciationDictionary(options.dictionary);
  const targets: AuditionTarget[] = connected
    .filter((c) => (picked.get(c.engine)?.length ?? 0) > 0)
    .map((c) => ({
      engine: c.engine,
      client: c.client,
      userDict: createUserDictClient({ baseUrl: c.client.baseUrl, fetch: options.fetch ?? fetch }),
      voices: picked.get(c.engine)!,
    }));
  const now = options.now();
  const outDir = options.out ?? join("audition", auditionTimestamp(now));
  const rows = await runAudition({
    targets,
    sentences,
    entries,
    dict,
    speed,
    repeat,
    outDir,
    log: options.log,
  });
  const machine = machineInfo();
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "results.csv"), renderCsv(rows, machine));
  await writeFile(
    join(outDir, "index.html"),
    renderHtml({ rows, sentences, entries, machine, generatedAt: now.toISOString() }),
  );
  options.log(`${rows.length} 件を書きました: ${join(outDir, "index.html")}`);
  return 0;
}

/** `vf voices <サブコマンド>`。 */
export async function runVoicesCommand(
  args: readonly string[],
  options: VoicesOptions,
): Promise<number> {
  const [sub, ...rest] = args;
  try {
    if (sub === "list" && rest.length === 0) return await list(options);
    if (sub === "audition" && rest.length === 0) {
      if (options.voices === undefined) {
        throw new UsageError("audition には --voices (ID の並び、または all) が要ります");
      }
      const engines = parseEngines(options.engines ?? "voicevox");
      const sentences =
        options.text !== undefined
          ? [{ id: "text", text: options.text }]
          : await loadAuditionScript(options.script ?? DEFAULT_AUDITION_SCRIPT);
      const connected = await Promise.all(engines.map((e) => connect(e, options)));
      return await audition(connected, sentences, options.voices, options);
    }
    if (sub === "say" && rest.length === 1) {
      if (options.engine === undefined || options.voice === undefined) {
        throw new UsageError("say には --engine と --voice が要ります");
      }
      const [engine] = parseEngines(options.engine);
      const connected = [await connect(engine!, options)];
      return await audition(connected, [{ id: "say", text: rest[0]! }], options.voice, options);
    }
    options.log(`不明なコマンドです: voices ${args.join(" ")}\n\n${VOICES_USAGE}`);
    return 2;
  } catch (error) {
    if (error instanceof UsageError) {
      options.log(`${error.message}\n\n${VOICES_USAGE}`);
      return 2;
    }
    throw error;
  }
}
