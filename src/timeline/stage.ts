import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StageContext, StageDefinition } from "../core/runner.js";
import { Script } from "../core/script-schema.js";
import { SHORTS_STATUS_FILE, type ShortsStatus } from "../core/shorts-status.js";
import { Topic } from "../core/types.js";
import { RenderInput } from "../render/schema.js";
import {
  DEFAULT_DICTIONARY_PATH,
  ENGINES,
  EngineUnavailableError,
  createSpeechEngineClient,
  createUserDictClient,
  loadPronunciationDictionary,
  silentWav,
  speechCredits,
  synthesizeLines,
  wavDurationMs,
  type SpeechEngineClient,
  type SpokenLine,
  type UserDictClient,
} from "../speech/index.js";
import { buildShorts, buildTimeline, landscapeParts } from "./build.js";
import { topicCard } from "./render-input.js";

export const TOPIC_FILE = "topic.json";
export const SCRIPT_FILE = "script.json";
export const RENDER_INPUT_DIR = "render-input";
export const CREDITS_FILE = "credits.json";

/** dry-run の無音の WAV の長さ。エンジンなしで、決まった長さのタイムラインにする。 */
export const DRY_RUN_LINE_MS = 2000;

export interface SynthStageDeps {
  dictionaryPath?: string;
  fetch?: typeof fetch;
  /** テストでエンジンを差し替える */
  engine?: { client: SpeechEngineClient; userDict: UserDictClient };
}

function dictionaryHash(path: string): string {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return "missing";
  }
}

/**
 * `synth` の段階: 台本から音声を合成し、音声の長さでタイムラインを作り、
 * `render-input/` (`render-input.json` と `audio/<lineId>.wav`) とクレジットを書く。
 * dry-run ではエンジンを使わず、決まった長さの無音の WAV を使う。
 */
export function createSynthStage(deps: SynthStageDeps = {}): StageDefinition {
  const dictionaryPath = deps.dictionaryPath ?? DEFAULT_DICTIONARY_PATH;
  return {
    name: "synth",
    inputs: [TOPIC_FILE, SCRIPT_FILE],
    outputs: [RENDER_INPUT_DIR, CREDITS_FILE, SHORTS_STATUS_FILE],
    hashExtra: (ctx) =>
      JSON.stringify([
        ctx.dryRun,
        ctx.config.speech,
        ctx.config.timeline,
        ctx.config.theme,
        ctx.config.formats,
      ]) + dictionaryHash(dictionaryPath),
    run: (ctx) => runSynth(ctx, deps, dictionaryPath),
  };
}

async function runSynth(ctx: StageContext, deps: SynthStageDeps, dictionaryPath: string) {
  const { speech, timeline: tl } = ctx.config;
  const topic = Topic.parse(JSON.parse(await readFile(join(ctx.runDir, TOPIC_FILE), "utf8")));
  const script = Script.parse(JSON.parse(await readFile(join(ctx.runDir, SCRIPT_FILE), "utf8")));
  const wantShorts = ctx.config.formats.includes("shorts");

  for (const speaker of script.speakers) {
    if (speech.voices[speaker.id] === undefined) {
      throw new Error(`設定 speech.voices に話し手 ${speaker.id} の声がありません`);
    }
  }
  const voiceFor = (speakerId: string) => speech.voices[speakerId]!;

  // 本編の全セリフ。Shorts を作るときだけ hook・outro も合成する
  const lines = [
    ...script.sections.flatMap((section) => section.lines),
    ...(wantShorts ? [script.shorts.hook, script.shorts.outro] : []),
  ];

  let spoken: Map<string, SpokenLine>;
  if (ctx.dryRun) {
    const wav = silentWav(DRY_RUN_LINE_MS);
    spoken = new Map(lines.map((line) => [line.id, { wav, durationMs: wavDurationMs(wav) }]));
  } else {
    const baseUrl = speech.baseUrl ?? ENGINES[speech.engine].defaultUrl;
    const engine = deps.engine ?? {
      client: createSpeechEngineClient({ baseUrl, ...(deps.fetch ? { fetch: deps.fetch } : {}) }),
      userDict: createUserDictClient({ baseUrl, ...(deps.fetch ? { fetch: deps.fetch } : {}) }),
    };
    try {
      await engine.client.health();
    } catch (error) {
      if (error instanceof EngineUnavailableError) {
        throw new Error(
          `${error.message}\n合成のエンジンを起動してから、もう一度実行してください`,
          {
            cause: error,
          },
        );
      }
      throw error;
    }
    const known = new Set((await engine.client.listVoices()).map((voice) => voice.styleId));
    for (const speaker of script.speakers) {
      const { styleId } = voiceFor(speaker.id);
      if (!known.has(styleId)) {
        throw new Error(`エンジンにスタイル ID ${styleId} がありません (話し手 ${speaker.id})`);
      }
    }
    const dictionary = await loadPronunciationDictionary(dictionaryPath);
    spoken = await synthesizeLines({
      client: engine.client,
      userDict: engine.userDict,
      dictionary: dictionary.entries,
      proposals: script.pronunciations,
      lines,
      styleIdFor: (speakerId) => voiceFor(speakerId).styleId,
      speed: speech.speed,
      intonation: speech.intonation,
      log: ctx.log,
    });
  }

  const durations = new Map([...spoken].map(([id, line]) => [id, line.durationMs]));
  const landscape = buildTimeline(landscapeParts(script), durations, {
    lineMs: tl.lineGapMs,
    sectionMs: tl.sectionGapMs,
  });
  const shorts = wantShorts
    ? buildShorts(
        script,
        durations,
        { lineMs: tl.shortsLineGapMs, sectionMs: tl.shortsSectionGapMs },
        tl.shortsMaxMs,
        { captionChars: ctx.config.script.captionChars },
      )
    : undefined;
  if (shorts?.timeline === undefined && shorts?.reason !== undefined) {
    ctx.log(`synth: 今日の Shorts は作りません (${shorts.reason})`);
  } else if (shorts && shorts.droppedLineIds.length > 0) {
    ctx.log(`synth: Shorts の長さの上限のため、${shorts.droppedLineIds.length} セリフを外しました`);
  }

  const shortsStatus: ShortsStatus = !wantShorts
    ? { schemaVersion: 1, status: "not-requested" }
    : shorts?.timeline
      ? { schemaVersion: 1, status: "made" }
      : {
          schemaVersion: 1,
          status: "skipped",
          reason: shorts?.reason ?? "理由は記録されていません",
        };
  await writeFile(
    join(ctx.runDir, SHORTS_STATUS_FILE),
    `${JSON.stringify(shortsStatus, null, 2)}\n`,
  );

  const input = RenderInput.parse({
    schemaVersion: 1,
    theme: ctx.config.theme,
    topic: topicCard(topic, script),
    landscape,
    ...(shorts?.timeline ? { shorts: shorts.timeline } : {}),
  });

  const dir = join(ctx.runDir, RENDER_INPUT_DIR);
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, "audio"), { recursive: true });
  const used = new Set(
    [input.landscape, input.shorts].flatMap((t) =>
      (t?.segments ?? []).flatMap((s) => s.lines.map((l) => l.id)),
    ),
  );
  for (const id of used) await writeFile(join(dir, "audio", `${id}.wav`), spoken.get(id)!.wav);
  await writeFile(join(dir, "render-input.json"), `${JSON.stringify(input, null, 2)}\n`);

  const credits = script.speakers.flatMap((speaker) => {
    const voice = voiceFor(speaker.id);
    if (voice.credit === null) return [];
    return voice.credit !== undefined
      ? [voice.credit]
      : speechCredits(speech.engine, [voice.characterName]);
  });
  await writeFile(
    join(ctx.runDir, CREDITS_FILE),
    `${JSON.stringify([...new Set(credits)], null, 2)}\n`,
  );
}
