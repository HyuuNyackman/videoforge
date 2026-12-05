import { STAGGER_FRAMES } from "./motion-rules.js";
import type { MechVerb, MechanismVisual } from "./scene.js";

// 仕組みの図の動きの時刻 (フレーム)。区間 (語りの 1 文) の先頭からの相対で、文の長さ `n` から決まる。
// 描画と、動きに合わせて音を付ける側が、同じ計算を使う。

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 手順の、この文での状態。終わった (前の文の手順)・いま動く (この文の手順)・まだ (あとの文の手順) */
export type StepPhase = "done" | "now" | "later";

export interface StepTiming {
  /** `visual.steps` の番号 */
  index: number;
  verb: MechVerb;
  phase: StepPhase;
  /** 動き始めと終わりのフレーム。終わった手順は文の前 (負)、まだの手順は文のあと */
  start: number;
  end: number;
}

export interface MechanismTiming {
  /** ものが現れるフレーム。前の文の続きなら、最初から出ている (負) */
  actors: number[];
  steps: StepTiming[];
}

/** 前の文の手順 (終わった) を置くフレーム。文の先頭より前なので、動きは完了した状態になる */
const SETTLED_START = -90;
const SETTLED_END = -60;
/** 手順の動きの長さ (フレーム) の下限と上限 */
const STEP_FRAMES_MIN = 14;
const STEP_FRAMES_MAX = 54;
/** 手順を並べる範囲 (文の長さに対する割合) */
const STEPS_FROM = 0.1;
const STEPS_FROM_CONTINUED = 0.06;
const STEPS_UNTIL = 0.94;
/** ものが現れる間隔 (フレーム)。同時に出さず、目で追える順に出す */
const ACTOR_GAP = STAGGER_FRAMES;

/** 手順の長さの目安に掛ける、動きごとの倍率 (長い動きほど大きい) */
const VERB_LENGTH: Record<MechVerb, number> = {
  send: 1,
  broadcast: 1,
  gather: 1,
  process: 1.1,
  transform: 1,
  split: 1,
  merge: 1,
  compare: 1,
  reject: 1,
  store: 0.9,
  repeat: 1.1,
  highlight: 0.7,
  appear: 0.6,
  vanish: 0.6,
};

export function mechanismTiming(visual: MechanismVisual, n: number): MechanismTiming {
  const continued = visual.continued === true;
  const actors = visual.actors.map((_, k) => (continued ? SETTLED_START : 2 + k * ACTOR_GAP));
  const lastActor = actors[actors.length - 1] ?? 0;

  const before = visual.before ?? 0;
  const steps: StepTiming[] = visual.steps.map((step, index) => {
    // 前の文までの手順は終わり、この文の手順がいま動き、あとの文の手順はまだ
    const phase: StepPhase =
      index < before ? "done" : step.lineId === visual.lineId ? "now" : "later";
    return {
      index,
      verb: step.verb,
      phase,
      start: phase === "done" ? SETTLED_START : n + 1000,
      end: phase === "done" ? SETTLED_END : n + 1000,
    };
  });
  const mine = steps.filter((step) => step.phase === "now").map((step) => step.index);

  const count = mine.length;
  if (count > 0) {
    const from = continued
      ? Math.round(n * STEPS_FROM_CONTINUED)
      : Math.max(Math.round(n * STEPS_FROM), lastActor + 10);
    const until = Math.round(n * STEPS_UNTIL);
    const weights = mine.map((i) => VERB_LENGTH[visual.steps[i]!.verb]);
    const total = weights.reduce((a, b) => a + b, 0);
    const room = Math.max(count * 4, until - from);
    let cursor = from;
    mine.forEach((i, k) => {
      const slot = (room * weights[k]!) / total;
      const length = clamp(Math.round(slot * 0.86), STEP_FRAMES_MIN, STEP_FRAMES_MAX);
      steps[i]!.start = Math.round(cursor);
      steps[i]!.end = Math.round(cursor) + length;
      cursor += slot;
    });
  }
  return { actors, steps };
}

/** 動きの中で、音を鳴らす時点 (開始 0 〜 終わり 1 の割合) */
export const IMPACT_AT: Record<MechVerb, number> = {
  send: 1,
  broadcast: 0.2,
  gather: 1,
  process: 1,
  transform: 0.5,
  split: 0.3,
  merge: 1,
  compare: 0.5,
  reject: 0.5,
  store: 1,
  repeat: 0.3,
  highlight: 0,
  appear: 0,
  vanish: 0,
};
