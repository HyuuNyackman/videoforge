import { FPS, segmentSpan, spanFrames } from "./frames.js";
import { IMPACT_AT, mechanismTiming } from "./mechanism-timing.js";
import type { MechVerb } from "./scene.js";
import type { RenderVisual, Timeline } from "./schema.js";

// 場面の動きの時刻 (フレーム)。区間 (語りの 1 文) の先頭からの相対で、文の長さ `n` (フレーム) から決まる。
// 描画の部品と、動きに合わせて音を付ける側が、同じ計算を使う。純粋な関数で、描画なしで計算できる。

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export type SceneVisual = Extract<
  RenderVisual,
  { component: "hook" | "network" | "mechanism" | "counter" | "outro" }
>;

/** 仕組みの手順の動きのイベントの種類。動き (`MechVerb`) ごとに 1 つ (`stepSend` など) */
export type StepEventKind = `step${Capitalize<MechVerb>}`;

export type SceneEventKind =
  /** 場面の切り替え (区間の先頭) */
  | "sceneStart"
  /** つかみで、古いものに × が付く */
  | "cross"
  /** つかみのものが灯る・つながりの節点が現れる */
  | "nodeLit"
  /** 題のグリッチが走り始める */
  | "titleGlitch"
  /** 光の粒が相手の節点に届く */
  | "particleArrive"
  /** 外れたものが弾かれる */
  | "reject"
  /** 周りの結果が中央に合わさる */
  | "merge"
  /** 数え上がりの始まり */
  | "countStart"
  /** 数え上がりの終わり */
  | "countEnd"
  /** 数の下の文字のチップが出る */
  | "chip"
  /** 締めの問いが出る */
  | "question"
  /** 仕組みの手順の動き (手順ごとに 1 つ) */
  | StepEventKind;

export interface SceneEvent {
  /** 区間の先頭からのフレーム (`timelineSceneEvents` では動画の先頭から) */
  frame: number;
  kind: SceneEventKind;
  /** 同じ種類の中の番号 (何番目の節点・粒・チップか) */
  index?: number;
}

// ---- つかみ ----

export interface HookTiming {
  /** 古いものに × が付くフレーム */
  cross: number[];
  /** 新しいものが灯るフレーム */
  lit: number[];
  /** 題のグリッチの始まり。題がなければ無し */
  title?: number;
}

/** 題のグリッチが続くフレーム数 */
export const TITLE_GLITCH_FRAMES = 20;

/** × が付いてから、古いものが消え始めるまでのフレーム数 (1.6 秒) */
export const X_HOLD_FRAMES = 48;
/** 題を出し続けたいフレーム数 (2.6 秒)。文が短いときは、新しいものが灯ったらすぐ出す */
export const TITLE_SHOW_FRAMES = 78;

export function hookTiming(
  visual: Extract<SceneVisual, { component: "hook" }>,
  n: number,
): HookTiming {
  const cross = visual.removed.map((_, i) => Math.round(n * 0.06) + 4 + i * 6);
  const lastCross = cross[cross.length - 1] ?? 0;
  const litFirst = Math.max(lastCross + 4, Math.round(n * 0.14));
  const litGap = clamp(Math.floor((n * 0.2) / Math.max(1, visual.lit.length)), 4, 8);
  const lit = visual.lit.map((_, i) => litFirst + i * litGap);
  const last = lit[lit.length - 1] ?? litFirst;
  // 題は、新しいものが灯り終わるころに出す。ただし 2.6 秒は見せられるよう、文の終わりから逆算して早める
  const title = Math.max((lit[0] ?? litFirst) + 6, Math.min(last + 10, n - TITLE_SHOW_FRAMES));
  return { cross, lit, ...(visual.title === undefined ? {} : { title }) };
}

// ---- つながりと通信 ----

/** 1 本の流れで出す光の粒の数の上限 */
export const PARTICLES_MAX = 14;

export interface NetworkTiming {
  /** 節点が現れるフレーム (0 番目が中央) */
  nodes: number[];
  /** 流れが始まるフレーム */
  flowStart: number[];
  /** 粒が端から端まで行くフレーム数 */
  travel: number;
  /** 粒と粒のあいだのフレーム数 */
  particleGap: number;
  /** 流れごとの粒の数。文の終わり近くまで途切れず流れる */
  particles: number[];
  /** 弾かれる流れの番号 (なければ -1)。粒は 8 割まで進んで跳ね返る */
  rejectFlow: number;
  /** 弾くフレーム (弾かれる粒が跳ね返るたび) */
  rejects: number[];
  /** 周りの結果が中央へ集まり始めるフレームと、着くフレーム。合わせなければ無し */
  mergeStart?: number;
  merge?: number;
}

/** 合わせるとき、周りの粒が中央へ行くフレーム数 */
export const MERGE_TRAVEL = 16;
/** 弾かれる粒が進む割合 (流れの長さに対して) と、そこに着く、粒の旅の中の時点 */
export const REJECT_REACH = 0.8;
export const REJECT_AT = 0.6;

/** 粒がこの割合の時点まで出続ける (文の長さに対して) */
const FLOW_UNTIL = 0.92;

export function networkTiming(
  visual: Extract<SceneVisual, { component: "network" }>,
  n: number,
): NetworkTiming {
  const nodes = visual.nodes.map((_, k) => (k === 0 ? 0 : 3 + k * 4));
  const nodesDone = nodes[nodes.length - 1] ?? 0;
  const base = Math.max(Math.round(n * 0.12), nodesDone + 6);
  const flowStart = visual.flows.map((_, j) => base + j * 7);
  const travel = clamp(Math.round(n * 0.16), 16, 36);
  const particleGap = clamp(Math.round(travel * 0.7), 8, 20);
  const particles = flowStart.map((start) =>
    clamp(Math.floor((n * FLOW_UNTIL - start - travel) / particleGap) + 1, 1, PARTICLES_MAX),
  );
  const rejectFlow =
    visual.reject === true && visual.flows.length > 0 ? visual.flows.length - 1 : -1;
  const rejects =
    rejectFlow < 0
      ? []
      : Array.from(
          { length: particles[rejectFlow] ?? 0 },
          (_, i) => (flowStart[rejectFlow] ?? 0) + i * particleGap + Math.round(travel * REJECT_AT),
        );
  const firstArrival = Math.max(0, ...flowStart.map((s) => s + travel));
  const mergeStart =
    visual.merge === true ? Math.max(Math.round(n * 0.7), firstArrival + 8) : undefined;
  return {
    nodes,
    flowStart,
    travel,
    particleGap,
    particles,
    rejectFlow,
    rejects,
    ...(mergeStart === undefined ? {} : { mergeStart, merge: mergeStart + MERGE_TRAVEL }),
  };
}

// ---- 数字 ----

export interface CounterTiming {
  countStart: number;
  countEnd: number;
  chips: number[];
}

export function counterTiming(
  visual: Extract<SceneVisual, { component: "counter" }>,
  n: number,
): CounterTiming {
  const countStart = 6;
  const countEnd = Math.max(countStart + 12, Math.round(n * 0.5));
  return { countStart, countEnd, chips: visual.chips.map((_, i) => countEnd + 3 + i * 5) };
}

// ---- 締め ----

/** 締めで引きに出る小さな節点の数 */
export const OUTRO_NODES = 8;

export interface OutroTiming {
  /** 小さな節点が灯るフレーム */
  lit: number[];
  question: number;
  /** 引き (拡大から元の大きさへ) が終わるフレーム */
  pullBackEnd: number;
}

export function outroTiming(n: number): OutroTiming {
  return {
    lit: Array.from({ length: OUTRO_NODES }, (_, i) => 2 + i * 2),
    question: Math.round(n * 0.25),
    pullBackEnd: Math.max(30, Math.round(n * 0.6)),
  };
}

// ---- 動きのイベント ----

/** 1 つの場面の動きのイベント (フレーム順)。`n` は、その文の長さ (フレーム) */
export function sceneEvents(visual: RenderVisual | undefined, n: number): SceneEvent[] {
  const events: SceneEvent[] = [{ frame: 0, kind: "sceneStart" }];
  switch (visual?.component) {
    case "hook": {
      const t = hookTiming(visual, n);
      t.cross.forEach((frame, index) => events.push({ frame, kind: "cross", index }));
      t.lit.forEach((frame, index) => events.push({ frame, kind: "nodeLit", index }));
      if (t.title !== undefined) events.push({ frame: t.title, kind: "titleGlitch" });
      break;
    }
    case "network": {
      const t = networkTiming(visual, n);
      t.nodes.forEach((frame, index) => events.push({ frame, kind: "nodeLit", index }));
      visual.flows.forEach((_, j) => {
        if (j === t.rejectFlow) return;
        for (let p = 0; p < (t.particles[j] ?? 0); p++) {
          events.push({
            frame: (t.flowStart[j] ?? 0) + p * t.particleGap + t.travel,
            kind: "particleArrive",
            index: j * PARTICLES_MAX + p,
          });
        }
      });
      t.rejects.forEach((frame, index) => events.push({ frame, kind: "reject", index }));
      if (t.merge !== undefined) events.push({ frame: t.merge, kind: "merge" });
      break;
    }
    case "mechanism": {
      const t = mechanismTiming(visual, n);
      // 前の文の続きの図は、場面の切り替えを鳴らさず、ものも出し直さない
      if (visual.continued === true) events.shift();
      else t.actors.forEach((frame, index) => events.push({ frame, kind: "nodeLit", index }));
      for (const step of t.steps) {
        if (step.phase !== "now") continue;
        const kind =
          `step${step.verb.charAt(0).toUpperCase()}${step.verb.slice(1)}` as StepEventKind;
        events.push({
          frame: Math.round(step.start + (step.end - step.start) * IMPACT_AT[step.verb]),
          kind,
          index: step.index,
        });
      }
      break;
    }
    case "counter": {
      const t = counterTiming(visual, n);
      events.push({ frame: t.countStart, kind: "countStart" });
      events.push({ frame: t.countEnd, kind: "countEnd" });
      t.chips.forEach((frame, index) => events.push({ frame, kind: "chip", index }));
      break;
    }
    case "outro": {
      const t = outroTiming(n);
      events.push({ frame: t.question, kind: "question" });
      break;
    }
    default:
      break;
  }
  return events.sort((a, b) => a.frame - b.frame);
}

export interface TimelineSceneEvent extends SceneEvent {
  segmentId: string;
}

/**
 * Shorts のタイムライン全体の動きのイベント。`frame` は動画の先頭から。
 * 場面は語りの文 (区間の最初のセリフ) の長さで動く。
 */
export function timelineSceneEvents(timeline: Timeline, fps = FPS): TimelineSceneEvent[] {
  return timeline.segments
    .flatMap((segment) => {
      const span = segmentSpan(segment, fps);
      const n = span.durationInFrames;
      return sceneEvents(segment.visual, n).map((event) => ({
        ...event,
        frame: span.from + event.frame,
        segmentId: segment.id,
      }));
    })
    .sort((a, b) => a.frame - b.frame);
}

/** 場面の文の長さ (フレーム)。区間のセリフの始めから終わりまで */
export function sceneFrames(timeline: Timeline, index: number, fps = FPS): number {
  const segment = timeline.segments[index];
  if (segment === undefined) return 1;
  return spanFrames(segment.startMs, segment.durationMs, fps).durationInFrames;
}

/** 場面の区間かどうか (場面の部品を持つ区間が 1 つでもあれば、Shorts はネオンの見た目になる) */
export function hasScenes(timeline: Timeline): boolean {
  return timeline.segments.some((segment) =>
    ["hook", "network", "mechanism", "counter", "outro"].includes(segment.visual?.component ?? ""),
  );
}
