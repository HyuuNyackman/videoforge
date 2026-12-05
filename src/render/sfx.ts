import { FPS, spanFrames } from "./frames.js";
import type { Sfx, Timeline } from "./schema.js";
import { PARTICLES_MAX, type SceneEventKind, type TimelineSceneEvent } from "./scene-timing.js";

// 場面の動きに合わせて鳴らす効果音。どの時刻にどの音を鳴らすかは、動きのイベントから
// 純粋な関数で決める。描画の側は、この一覧のとおりに音を重ねるだけ。

/** 効果音の名前。ファイルは `remotion/sfx/<名前>.wav` */
export const SFX_NAMES = [
  "swish",
  "glitch",
  "pop",
  "ping",
  "thud",
  "chime",
  "tick",
  "finale",
] as const;
export type SfxName = (typeof SFX_NAMES)[number];

/** 設定の効果音 */
export interface SfxSettings {
  enabled: boolean;
  /** 効果音の基準の音量 (0〜1)。語りを 1 としたときの大きさ */
  volume: number;
  /** 語りが鳴っている間に、音量へ掛ける割合 (0〜1) */
  duck: number;
}

/** 効果音の音量の既定。語りより十分小さくする */
export const DEFAULT_SFX_VOLUME = 0.25;
/** 語りが鳴っている間の割合の既定。さらに半分に下げる */
export const DEFAULT_SFX_DUCK = 0.5;
/** 1 本の動画で鳴らす効果音の数の上限 */
export const SFX_MAX_CUES = 30;
/** 数え上がりのカチカチの間隔 (フレーム) と、1 回の数え上がりで鳴らす数の上限 */
export const TICK_GAP_FRAMES = 8;
export const TICK_MAX = 4;
/** 灯る音を鳴らす数の上限 (場面ごと) と、届く音の数の上限 (流れ 1 本ごと) */
export const LIT_MAX_PER_SCENE = 3;
export const ARRIVE_MAX_PER_FLOW = 2;

/** 各効果音の長さ (秒)。ファイルの長さと合わせる (テストで確かめる) */
export const SFX_SECONDS: Record<SfxName, number> = {
  swish: 0.28,
  glitch: 0.32,
  pop: 0.14,
  ping: 0.12,
  thud: 0.28,
  chime: 0.8,
  tick: 0.045,
  finale: 1.1,
};

/** 同じ音を続けて鳴らすときの最短の間隔 (秒)。これより近いものは間引く */
export const SFX_MIN_GAP_SEC: Record<SfxName, number> = {
  swish: 0.25,
  glitch: 0.25,
  pop: 0.15,
  ping: 0.6,
  thud: 0.8,
  chime: 0.25,
  tick: 0.15,
  finale: 0.25,
};

/** 音ごとの音量の釣り合い (基準の音量に掛ける) */
const SFX_GAIN: Record<SfxName, number> = {
  swish: 0.7,
  glitch: 0.6,
  pop: 0.8,
  ping: 0.5,
  thud: 1,
  chime: 0.9,
  tick: 0.5,
  finale: 1,
};

/** 上限を超えたときに残す順 (先ほど残す) */
const SFX_PRIORITY: readonly SfxName[] = [
  "finale",
  "chime",
  "thud",
  "glitch",
  "swish",
  "pop",
  "tick",
  "ping",
];

/** 動きのイベントと音の対応。ここに無い動き (× が付く・チップ・問い) は、音を付けない */
const SOUND_OF: Partial<Record<SceneEventKind, SfxName>> = {
  sceneStart: "swish",
  titleGlitch: "glitch",
  nodeLit: "pop",
  particleArrive: "ping",
  reject: "thud",
  merge: "chime",
  countEnd: "finale",
  // 比べる: 見出しと行は pop、勝ちは ping、勝ち越しは finale。
  // 手順: 矢印は swish、段が強くなるのは pop、最後の段は chime。警告: 見出しは thud、点滅は glitch
  sideIn: "pop",
  rowIn: "pop",
  verdict: "ping",
  crown: "finale",
  arrowGo: "swish",
  stageOn: "pop",
  stageDone: "chime",
  alarm: "thud",
  blink: "glitch",
  // 第 2 弾の型: 部品が現れるのは pop、打ち込みは tick、要所・押されるのは ping、切り替えは swish、山場は chime
  itemIn: "pop",
  typeLine: "tick",
  hit: "ping",
  flip: "swish",
  settle: "chime",
  // 仕組みの手順: 運ぶ動きは着いたときの ping、広がる・分かれる動きは swish、
  // 合わさる・済む動きは chime・tick、はじく動きは thud
  stepSend: "ping",
  stepBroadcast: "swish",
  stepGather: "ping",
  stepProcess: "tick",
  stepTransform: "glitch",
  stepSplit: "swish",
  stepMerge: "chime",
  stepCompare: "pop",
  stepReject: "thud",
  stepStore: "pop",
  stepRepeat: "tick",
  stepHighlight: "ping",
  stepAppear: "pop",
  stepVanish: "swish",
};

export interface SfxCue {
  /** 動画の先頭からのフレーム */
  frame: number;
  sound: SfxName;
  /** 0〜1。語りが鳴っている間は下げてある */
  volume: number;
  /** 元の動きのイベント */
  kind: SceneEventKind;
  segmentId: string;
}

/** 設定から描画の入力の値にする。無効なら `undefined` (効果音なし) */
export function chooseSfx(settings: SfxSettings): Sfx | undefined {
  return settings.enabled ? { volume: settings.volume, duck: settings.duck } : undefined;
}

/** 語りが鳴っている区間 (フレーム)。`[from, to)` */
export function speechFrameRanges(timeline: Timeline, fps = FPS): [number, number][] {
  return timeline.segments.flatMap((segment) =>
    segment.lines.map((line): [number, number] => {
      const span = spanFrames(line.startMs, line.durationMs, fps);
      return [span.from, span.from + span.durationInFrames];
    }),
  );
}

type Candidate = Omit<SfxCue, "volume">;

/** 動きのイベントを、鳴らす音の候補にする。数え上がりは、始まりから終わりまでカチカチを並べる */
function candidates(events: readonly TimelineSceneEvent[]): Candidate[] {
  const out: Candidate[] = [];
  const lit = new Map<string, number>();
  events.forEach((event, i) => {
    const sound = SOUND_OF[event.kind];
    if (event.kind === "nodeLit") {
      const n = lit.get(event.segmentId) ?? 0;
      lit.set(event.segmentId, n + 1);
      if (n >= LIT_MAX_PER_SCENE) return;
    }
    if (
      event.kind === "particleArrive" &&
      (event.index ?? 0) % PARTICLES_MAX >= ARRIVE_MAX_PER_FLOW
    ) {
      return;
    }
    if (sound !== undefined) {
      out.push({ frame: event.frame, sound, kind: event.kind, segmentId: event.segmentId });
    }
    if (event.kind === "countStart") {
      const end = events
        .slice(i + 1)
        .find((e) => e.kind === "countEnd" && e.segmentId === event.segmentId);
      if (end === undefined) return;
      for (
        let t = 0, frame = event.frame;
        frame < end.frame && t < TICK_MAX;
        t++, frame += TICK_GAP_FRAMES
      ) {
        out.push({ frame, sound: "tick", kind: "countStart", segmentId: event.segmentId });
      }
    }
  });
  return out;
}

/**
 * 動きのイベントから、効果音を鳴らす時刻の一覧 (フレーム順) を作る。
 * - 同じ音は、最短の間隔 (`SFX_MIN_GAP_SEC`) より近いものを間引く
 * - 全体が `maxCues` を超えるときは、優先の低い音から落とす
 * - 語りが鳴っている間は、音量に `duck` を掛けて下げる
 * - `settings.enabled` が false なら空
 */
export function buildSfxCues(
  events: readonly TimelineSceneEvent[],
  speech: readonly (readonly [number, number])[],
  settings: SfxSettings,
  options: { fps?: number; maxCues?: number } = {},
): SfxCue[] {
  if (!settings.enabled) return [];
  const fps = options.fps ?? FPS;
  const maxCues = options.maxCues ?? SFX_MAX_CUES;

  const sorted = candidates(events).sort((a, b) => a.frame - b.frame);
  const lastAt = new Map<SfxName, number>();
  const kept: Candidate[] = [];
  for (const cue of sorted) {
    const last = lastAt.get(cue.sound);
    if (last !== undefined && cue.frame - last < SFX_MIN_GAP_SEC[cue.sound] * fps - 1e-9) continue;
    lastAt.set(cue.sound, cue.frame);
    kept.push(cue);
  }

  let limited = kept;
  if (kept.length > maxCues) {
    const keep = new Set(
      kept
        .map((cue, index) => ({ cue, index }))
        .sort(
          (a, b) =>
            SFX_PRIORITY.indexOf(a.cue.sound) - SFX_PRIORITY.indexOf(b.cue.sound) ||
            a.index - b.index,
        )
        .slice(0, Math.max(0, maxCues))
        .map((x) => x.cue),
    );
    limited = kept.filter((cue) => keep.has(cue));
  }

  return limited.map((cue) => {
    const speaking = speech.some(([from, to]) => cue.frame >= from && cue.frame < to);
    const volume = settings.volume * SFX_GAIN[cue.sound] * (speaking ? settings.duck : 1);
    return { ...cue, volume: Math.min(1, Math.max(0, volume)) };
  });
}

/** 一覧を、人が読めるテキストにする (どの時刻にどの音か)。聞いて確かめるときの手がかり */
export function describeSfxCues(cues: readonly SfxCue[], fps = FPS): string {
  const rows = cues.map(
    (cue) =>
      `${(cue.frame / fps).toFixed(2).padStart(6)} s  frame ${String(cue.frame).padStart(4)}  ` +
      `${cue.sound.padEnd(6)} 音量 ${cue.volume.toFixed(3)}  (${cue.segmentId} / ${cue.kind})`,
  );
  return [`効果音 ${cues.length} 件`, ...rows, ""].join("\n");
}
