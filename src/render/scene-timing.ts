import { FPS, segmentSpan, spanFrames } from "./frames.js";
import { IMPACT_AT, mechanismTiming } from "./mechanism-timing.js";
import { MOTION_RULES, STAGGER_FRAMES, lead, type MotionLead } from "./motion-rules.js";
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
  /** 古いものが消え始めるフレーム。題のグリッチが終わってから、順に消える */
  vanish: number[];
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
  // 同時に動かす主役を絞るため、× → 灯る → 題 → 消える を、間隔をあけて順に動かす
  const cross = visual.removed.map((_, i) => Math.round(n * 0.06) + 4 + i * STAGGER_FRAMES);
  const lastCross = cross[cross.length - 1] ?? 0;
  const litFirst = Math.max(
    cross.length === 0 ? 0 : lastCross + STAGGER_FRAMES,
    Math.round(n * 0.14),
  );
  const litGap = clamp(
    Math.floor((n * 0.2) / Math.max(1, visual.lit.length)),
    STAGGER_FRAMES,
    STAGGER_FRAMES + 3,
  );
  const lit = visual.lit.map((_, i) => litFirst + i * litGap);
  const last = lit[lit.length - 1] ?? litFirst;
  // 題は、新しいものが灯り終わるころに出す。ただし 2.6 秒は見せられるよう、文の終わりから逆算して早める
  const title = Math.max(last + STAGGER_FRAMES, Math.min(last + 10, n - TITLE_SHOW_FRAMES));
  // 消えるのは、題のグリッチが終わってから (題が主役のあいだは、古いものは動かない)
  const settled =
    visual.title === undefined ? last + MOTION_RULES.leadFrames : title + TITLE_GLITCH_FRAMES;
  const vanish = visual.removed.map((_, i) =>
    Math.max((cross[i] ?? 0) + X_HOLD_FRAMES, settled + i * STAGGER_FRAMES),
  );
  return { cross, lit, vanish, ...(visual.title === undefined ? {} : { title }) };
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
  /** 流れのラベルがまとめて消え始めるフレーム。粒が届き、弾く動きが終わってから消す */
  labelOut: number;
  /** 周りの結果が中央へ集まり始めるフレームと、着くフレーム。合わせなければ無し */
  mergeStart?: number;
  merge?: number;
}

/** 合わせるとき、周りの粒が中央へ行くフレーム数 */
export const MERGE_TRAVEL = 16;
/** 弾かれる粒が進む割合 (流れの長さに対して) と、そこに着く、粒の旅の中の時点 */
export const REJECT_REACH = 0.8;
export const REJECT_AT = 0.6;
/** 弾かれるたびに × を出して揺らすのは、はじめの何回までか。あとの跳ね返りは、粒の動きだけにする */
export const REJECT_MARKS = 2;

/** 粒がこの割合の時点まで出続ける (文の長さに対して) */
const FLOW_UNTIL = 0.92;

export function networkTiming(
  visual: Extract<SceneVisual, { component: "network" }>,
  n: number,
): NetworkTiming {
  const nodes = visual.nodes.map((_, k) => k * STAGGER_FRAMES);
  const nodesDone = nodes[nodes.length - 1] ?? 0;
  const base = Math.max(Math.round(n * 0.12), nodesDone + STAGGER_FRAMES);
  const flowStart = visual.flows.map((_, j) => base + j * STAGGER_FRAMES);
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
  const lastMark = rejects[Math.min(rejects.length, REJECT_MARKS) - 1];
  const labelOut = Math.max(
    (flowStart[flowStart.length - 1] ?? 0) + travel + 6,
    lastMark === undefined ? 0 : lastMark + MOTION_RULES.leadFrames,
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
    labelOut,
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
  return {
    countStart,
    countEnd,
    chips: visual.chips.map((_, i) => countEnd + 3 + i * STAGGER_FRAMES),
  };
}

// ---- 締め ----

/** 締めで輪になる小さな節点の数 */
export const OUTRO_NODES = 8;

export interface OutroTiming {
  /** 小さな節点が灯るフレーム */
  lit: number[];
  /** 締めの問いが出るフレーム。輪が灯り終わってから出す */
  question: number;
}

export function outroTiming(n: number): OutroTiming {
  const lit = Array.from({ length: OUTRO_NODES }, (_, i) => 2 + i * STAGGER_FRAMES);
  const last = lit[lit.length - 1] ?? 0;
  return { lit, question: Math.max(Math.round(n * 0.25), last + STAGGER_FRAMES) };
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

// ---- 主役の動き ----

/** 流れのラベルが出る・消えるフレーム数 */
export const FLOW_LABEL_IN = 8;
export const FLOW_LABEL_OUT = 12;
/** 数の場面で、数と下の文字が現れるフレーム数 */
export const COUNTER_ENTER = 8;
/** 締めの問いが出るフレーム数 */
export const QUESTION_IN = 10;
/** つかみで、古いものが消えるフレーム数 */
export const VANISH_FRAMES = 12;
/** 仕組みで、ものが現れるフレーム数 */
const ACTOR_IN = MOTION_RULES.leadFrames;

/**
 * 場面の「主役の動き」の一覧 (区間の先頭からのフレーム)。同時に動く数の上限は `MOTION_RULES.maxLeads`。
 * 数えるもの: 文字の出入り・数の数え上がり・ものの登場と退場・ばねの跳ね・輪の広がり・図形の変形・色の点滅。
 * 数えないもの: 背景の点の格子と漂う粒・線を流れる粒 (つながりの表現)・場面の切り替えの走査線。
 */
export function sceneLeads(visual: RenderVisual | undefined, n: number): MotionLead[] {
  const leads: MotionLead[] = [];
  switch (visual?.component) {
    case "hook": {
      const t = hookTiming(visual, n);
      t.cross.forEach((at, i) => leads.push(lead(at, `× が付く ${i}`)));
      t.lit.forEach((at, i) => leads.push(lead(at, `灯る ${i}`)));
      if (t.title !== undefined) leads.push(lead(t.title, "題のグリッチ", TITLE_GLITCH_FRAMES));
      t.vanish.forEach((at, i) => leads.push(lead(at, `古いものが消える ${i}`, VANISH_FRAMES)));
      break;
    }
    case "network": {
      const t = networkTiming(visual, n);
      t.nodes.forEach((at, k) => leads.push(lead(at, `節点が現れる ${k}`)));
      visual.flows.forEach((flow, j) => {
        if (flow.label === undefined) return;
        const at = t.flowStart[j] ?? 0;
        leads.push(lead(at, `ラベルが出る ${j}`, FLOW_LABEL_IN));
      });
      if (visual.flows.some((flow) => flow.label !== undefined)) {
        leads.push(lead(t.labelOut, "ラベルがまとめて消える", FLOW_LABEL_OUT));
      }
      t.rejects
        .slice(0, REJECT_MARKS)
        .forEach((at, i) => leads.push(lead(at, `弾かれて揺れる ${i}`)));
      if (t.merge !== undefined) leads.push(lead(t.merge, "中央に合わさる", 22));
      break;
    }
    case "counter": {
      const t = counterTiming(visual, n);
      leads.push(lead(0, "数が現れる", COUNTER_ENTER));
      leads.push({ start: t.countStart, end: t.countEnd, label: "数え上がる" });
      t.chips.forEach((at, i) => leads.push(lead(at, `チップが出る ${i}`)));
      break;
    }
    case "outro": {
      const t = outroTiming(n);
      t.lit.forEach((at, i) => leads.push(lead(at, `輪の節点が灯る ${i}`)));
      leads.push(lead(t.question, "問いが出る", QUESTION_IN));
      break;
    }
    case "mechanism": {
      const t = mechanismTiming(visual, n);
      if (visual.continued !== true) {
        t.actors.forEach((at, i) => leads.push(lead(at, `ものが現れる ${i}`, ACTOR_IN)));
      }
      for (const step of t.steps) {
        if (step.phase !== "now") continue;
        leads.push({ start: step.start, end: step.end, label: `手順 ${step.index} ${step.verb}` });
      }
      break;
    }
    default:
      break;
  }
  return leads.sort((a, b) => a.start - b.start);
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

/** Shorts のタイムライン全体の主役の動き。`frame` は動画の先頭から。区間ごとに数える */
export function timelineSceneLeads(
  timeline: Timeline,
  fps = FPS,
): { segmentId: string; leads: MotionLead[] }[] {
  return timeline.segments.map((segment) => {
    const span = segmentSpan(segment, fps);
    return {
      segmentId: segment.id,
      leads: sceneLeads(segment.visual, span.durationInFrames).map((l) => ({
        ...l,
        start: span.from + l.start,
        end: span.from + l.end,
      })),
    };
  });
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
