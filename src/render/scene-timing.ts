import { FPS, segmentSpan, spanFrames } from "./frames.js";
import { IMPACT_AT, mechanismTiming } from "./mechanism-timing.js";
import { MOTION_RULES, STAGGER_FRAMES, lead, type MotionLead } from "./motion-rules.js";
import type { MechVerb } from "./scene.js";
import type { BackdropPattern } from "./scene-colors.js";
import type { RenderVisual, Timeline } from "./schema.js";

// 場面の動きの時刻 (フレーム)。区間 (語りの 1 文) の先頭からの相対で、文の長さ `n` (フレーム) から決まる。
// 描画の部品と、動きに合わせて音を付ける側が、同じ計算を使う。純粋な関数で、描画なしで計算できる。

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export type SceneVisual = Extract<
  RenderVisual,
  {
    component:
      | "hook"
      | "network"
      | "mechanism"
      | "counter"
      | "outro"
      | "versus"
      | "procedure"
      | "warning"
      | "chart"
      | "snippet"
      | "stack"
      | "timeline"
      | "beforeafter"
      | "benefits"
      | "browser";
  }
>;

/** 仕組みの手順の動きのイベントの種類。動き (`MechVerb`) ごとに 1 つ (`stepSend` など) */
export type StepEventKind = `step${Capitalize<MechVerb>}`;

export type SceneEventKind =
  /** 場面の切り替え (区間の先頭) */
  | "sceneStart"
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
  /** 比べるで、左右の見出しが現れる */
  | "sideIn"
  /** 比べるで、項目の行が埋まる */
  | "rowIn"
  /** 比べるで、勝った側が光る */
  | "verdict"
  /** 比べるで、勝ち越した側の枠が光る */
  | "crown"
  /** 手順で、矢印が伸び始める */
  | "arrowGo"
  /** 手順で、次の段が強くなる */
  | "stageOn"
  /** 手順で、最後の段が強くなる */
  | "stageDone"
  /** 警告の見出しが出る */
  | "alarm"
  /** 警告の項目が点滅しはじめる */
  | "blink"
  /** 棒・層・点・画面の要素が現れる */
  | "itemIn"
  /** コードの 1 行が打ち込まれる・ブラウザの枠のアドレスが打ち込まれる */
  | "typeLine"
  /** 要所が光る・ブラウザの枠で、押される */
  | "hit"
  /** 前と後で、画面が切り替わる */
  | "flip"
  /** 山場が決まる (いちばん大きい棒・今の層・最後の点・最後に変わった行) */
  | "settle"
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
  /** 題のグリッチが始まるフレーム */
  title: number;
  /** 題材の表現の部品が現れるフレーム。順に並び、最後が山場 */
  items: number[];
}

/** 題のグリッチが続くフレーム数 */
export const TITLE_GLITCH_FRAMES = 20;

/** 題が見え始める遅さの上限 (フレーム、0.5 秒) と、読める状態になる遅さの上限 (1 秒) */
export const HOOK_VISIBLE_BY = 15;
export const HOOK_READABLE_BY = 30;

/** つかみの表現で、順に現れる部品の数 (題材の背景の模様ごと)。最後の 1 つが山場 */
export const HOOK_ITEMS: Record<BackdropPattern, number> = {
  /** 錠前・サーバーなどの節点 5 つ → 盾 */
  shield: 6,
  /** 時計 → 旗 → ロケットが走り出す (光の線は、背景として始めから薄く流れる) */
  speed: 3,
  /** 粒が降りる → 行が組み上がる → 問い合わせの光が 1 行を拾う */
  grid: 3,
  /** 節点 6 つ → 中央 */
  network: 7,
  /** 段 5 つ (順にチェックが付く) */
  pipeline: 5,
  /** 中央の絵 → 最初の吹き出し */
  ai: 2,
  /** 広がる輪 */
  dots: 1,
};

/** データの表現で、行が組み上がるフレーム数 (部品の 2 つ目) */
export const GRID_ROWS_FRAMES = 24;

/** 表現の最初の部品が現れるフレーム。題のグリッチの終わり近く (題と最初の部品の重なりは 2 つまで) */
export const HOOK_FIRST_ITEM = 14;

/**
 * つかみ: 題は、最初の語りの文と同時に (先頭から) 見え始め、グリッチが終わる前から読める。
 * 題材の表現 (通信・流れ) を中央に出し、部品を 1 つずつ、6 フレーム以上あけて出す。
 * 主役の動きは、題と部品の登場だけ。線を流れる粒・走る光・広がり続ける輪は、背景と同じく数えない。
 */
export function hookTiming(n: number, pattern: BackdropPattern = "dots"): HookTiming {
  const count = HOOK_ITEMS[pattern];
  const stride = clamp(Math.floor((n * 0.5) / count), STAGGER_FRAMES, STAGGER_FRAMES + 6);
  return {
    title: 0,
    items: Array.from({ length: count }, (_, i) => HOOK_FIRST_ITEM + i * stride),
  };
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

/** 締めの題の言葉が出るフレーム数 */
export const OUTRO_TITLE_IN = 16;

export interface OutroTiming {
  /** 冒頭の題の言葉が戻るフレーム */
  title: number;
}

/** 締め: 題の言葉と下線だけのシンプルな見た目。背景のアイコンの流れは続く */
export function outroTiming(n: number): OutroTiming {
  return { title: Math.min(8, Math.max(2, Math.round(n * 0.05))) };
}

// ---- 比べる ----

/** 比べるで、行が埋まる・勝ちが光る間隔 (フレーム) の上限 */
const VERSUS_STRIDE_MAX = 18;

export interface VersusTiming {
  /** 左右の見出しが現れるフレーム */
  header: number;
  /** 項目の行が埋まるフレーム */
  rows: number[];
  /** 勝った側が光るフレーム。勝ちのない行は無し */
  verdicts: (number | undefined)[];
  /** 勝ち越した側 (同数・勝ちなしは無し) と、その枠が光るフレーム */
  winner?: { side: "left" | "right"; at: number };
}

/** 勝ち越した側。同数や、勝ちのない比べるは無し */
export function versusWinner(
  visual: Extract<SceneVisual, { component: "versus" }>,
): "left" | "right" | undefined {
  const left = visual.rows.filter((row) => row.win === "left").length;
  const right = visual.rows.filter((row) => row.win === "right").length;
  return left === right ? undefined : left > right ? "left" : "right";
}

export function versusTiming(
  visual: Extract<SceneVisual, { component: "versus" }>,
  n: number,
): VersusTiming {
  const wins = visual.rows.filter((row) => row.win !== undefined).length;
  const side = versusWinner(visual);
  // 見出し → (行 → 勝ち) を順に → 勝ち越し。1 つずつ、間隔をあけて動かす
  const count = 1 + visual.rows.length + wins + (side === undefined ? 0 : 1);
  const stride = clamp(Math.floor((n * 0.75) / count), STAGGER_FRAMES, VERSUS_STRIDE_MAX);
  let k = 0;
  const next = (): number => 2 + k++ * stride;
  const header = next();
  const rows: number[] = [];
  const verdicts: (number | undefined)[] = [];
  for (const row of visual.rows) {
    rows.push(next());
    verdicts.push(row.win === undefined ? undefined : next());
  }
  return {
    header,
    rows,
    verdicts,
    ...(side === undefined ? {} : { winner: { side, at: next() } }),
  };
}

// ---- 手順 ----

/** 矢印が伸びるフレーム数 */
export const ARROW_FRAMES = 10;

export interface ProcedureTiming {
  /** 段が強くなるフレーム (最初の段は、最初から) */
  stages: number[];
  /** 矢印が伸び始めるフレーム (段 i から段 i+1 へ)。次の段が強くなるのと同時に伸び終わる */
  arrows: number[];
}

export function procedureTiming(
  visual: Extract<SceneVisual, { component: "procedure" }>,
  n: number,
): ProcedureTiming {
  const count = visual.stages.length;
  // 段の間隔は、矢印が伸びきってから次の段が強くなる長さを下限にする
  const stride = clamp(Math.floor((n * 0.75) / count), MOTION_RULES.leadFrames, 36);
  const stages = visual.stages.map((_, i) => 2 + i * stride);
  const arrows = stages.slice(1).map((at) => at - ARROW_FRAMES);
  return { stages, arrows };
}

/** 時刻 `frame` で強い段 (まだ始まっていなければ -1) */
export function activeStage(t: ProcedureTiming, frame: number): number {
  let active = -1;
  t.stages.forEach((at, i) => {
    if (frame >= at) active = i;
  });
  return active;
}

// ---- 警告 ----

/** 警告の点滅が続くフレーム数の上限 (3 回の点灯) */
export const BLINK_FRAMES = 18;

export interface WarningTiming {
  /** 見出しが出るフレーム */
  banner: number;
  /** 項目が点滅しはじめるフレーム。点滅は 1 回に 1 項目 (次の点滅は、前の点滅が終わってから) */
  alerts: number[];
  /** 点滅が続くフレーム数 */
  blink: number;
}

export function warningTiming(
  visual: Extract<SceneVisual, { component: "warning" }>,
  n: number,
): WarningTiming {
  const count = visual.alerts.length + 1;
  const stride = clamp(Math.floor((n * 0.75) / count), MOTION_RULES.leadFrames, 30);
  const banner = 2;
  return {
    banner,
    alerts: visual.alerts.map((_, i) => banner + (i + 1) * stride),
    blink: Math.min(stride, BLINK_FRAMES),
  };
}

/** 点滅の 1 回の中で、赤が点いているか (`local` は点滅の始まりからのフレーム)。点く・消える・点く・消える・点く */
export function blinkOn(local: number, blink: number): boolean {
  if (local < 0) return false;
  if (local >= blink) return true;
  return Math.floor((local / blink) * 5) % 2 === 0;
}

// ---- 第 2 弾の型 (グラフ・コード・積み重ね・年表・前と後・ブラウザの枠) ----
// どれも、部品を 1 つずつ、6 フレーム以上あけて並べる (主役の動きは 12 フレームなので、同時は 2 つまで)。

/** 区間の先頭から `count` 個の動きを、文の長さ `n` の 75% までに並べる時刻。間隔は `min`〜`max` */
export function sequenceFrames(
  n: number,
  count: number,
  min = STAGGER_FRAMES,
  max = 24,
  first = 2,
): number[] {
  const stride = clamp(Math.floor((n * 0.75) / Math.max(1, count)), min, max);
  return Array.from({ length: count }, (_, i) => first + i * stride);
}

type Of<K extends SceneVisual["component"]> = Extract<SceneVisual, { component: K }>;

export interface ChartTiming {
  /** 棒が伸び始めるフレーム */
  bars: number[];
  /** 良い方の棒が強調されるフレーム。強調する棒がなければ無し */
  peak?: number;
}

/** 強調する棒の番号 (良い方向 `better` の棒。同じ値なら先に出る方)。向きがない・値が全部同じなら無し */
export function chartPeak(visual: Of<"chart">): number | undefined {
  if (visual.better === undefined) return undefined;
  const sign = visual.better === "high" ? 1 : -1;
  const best = visual.bars.reduce(
    (b, bar, i) => (sign * bar.value > sign * visual.bars[b]!.value ? i : b),
    0,
  );
  return visual.bars.every((bar) => bar.value === visual.bars[0]!.value) ? undefined : best;
}

export function chartTiming(visual: Of<"chart">, n: number): ChartTiming {
  const highlight = chartPeak(visual) !== undefined;
  const all = sequenceFrames(n, visual.bars.length + (highlight ? 1 : 0), STAGGER_FRAMES, 18);
  return highlight ? { bars: all.slice(0, -1), peak: all[all.length - 1]! } : { bars: all };
}

/** コードの 1 行が打ち込まれるフレーム数 (1 行 = 主役の動き 1 つ) */
export const TYPE_FRAMES = 12;

export interface SnippetTiming {
  /** 行が打ち込まれ始めるフレーム */
  lines: number[];
  /** 要所が光るフレーム (`marks` ごと) */
  marks: number[];
}

export function snippetTiming(visual: Of<"snippet">, n: number): SnippetTiming {
  const marks = visual.marks ?? [];
  const all = sequenceFrames(n, visual.lines.length + marks.length, TYPE_FRAMES, 24);
  return { lines: all.slice(0, visual.lines.length), marks: all.slice(visual.lines.length) };
}

export interface StackTiming {
  /** 層が現れるフレーム (下から) */
  layers: number[];
  /** 今の層が光るフレーム */
  focus: number;
}

/** 光る層の番号 (下から。指定がなければ、いちばん上) */
export function stackFocus(visual: Of<"stack">): number {
  return Math.min(visual.focus ?? visual.layers.length - 1, visual.layers.length - 1);
}

export function stackTiming(visual: Of<"stack">, n: number): StackTiming {
  const all = sequenceFrames(n, visual.layers.length + 1, STAGGER_FRAMES, 18);
  return { layers: all.slice(0, -1), focus: all[all.length - 1]! };
}

export interface TimelineTiming {
  /** 点が現れる (線が伸びる) フレーム */
  points: number[];
}

export function timelineTiming(visual: Of<"timeline">, n: number): TimelineTiming {
  return { points: sequenceFrames(n, visual.points.length, STAGGER_FRAMES, 24) };
}

/** 今の点の番号 (まだ始まっていなければ -1) */
export function activePoint(t: TimelineTiming, frame: number): number {
  let active = -1;
  t.points.forEach((at, i) => {
    if (frame >= at) active = i;
  });
  return active;
}

/**
 * 項目の出る時刻を、語りの位置 `want` (フレーム) に合わせて、間を `gap` 以上あけて、`min`〜`max` に収めて決める。
 * 収まらないほど詰まるときは、`min`〜`max` に均等に置く (間は `tightGap` 以上)。
 */
export function spreadStarts(
  want: number[],
  gap: number,
  min: number,
  max: number,
  tightGap = gap,
): number[] {
  const count = want.length;
  if (count === 0) return [];
  if (max - min < (count - 1) * gap) {
    // 詰まるときは、動きが 2 つまでしか重ならない間隔 (`tightGap`) まで詰める。最後の動きは、文の終わりを越えることがある
    const stride = count > 1 ? Math.max(tightGap, (max - min) / (count - 1)) : 0;
    return want.map((_, i) => Math.round(min + i * stride));
  }
  const out: number[] = [];
  want.forEach((w, i) => out.push(Math.max(min, Math.round(w), i === 0 ? min : out[i - 1]! + gap)));
  for (let i = count - 1; i >= 0; i--) {
    const limit = i === count - 1 ? max : out[i + 1]! - gap;
    out[i] = Math.min(out[i]!, limit);
  }
  return out;
}

/** 位置 (`cues`) がなければ、`lo`〜`hi` の割合に均等に置く */
function cueFrames(
  cues: readonly number[] | undefined,
  count: number,
  n: number,
  lo: number,
  hi: number,
): number[] {
  return Array.from({ length: count }, (_, i) => {
    const cue = cues?.[i] ?? lo + ((hi - lo) * i) / Math.max(1, count - 1);
    return cue * n;
  });
}

export interface BeforeAfterTiming {
  /** 行が現れるフレーム (前の状態で出る)。行は 1 つずつ少しずらして現れるが、表が現れる動き 1 つとして数える */
  rows: number[];
  /** 行が後へ切り替わるフレーム。行ごとに順に、間をあけて切り替わる (主役は 1 行ずつ) */
  flips: number[];
}

/** 行が後へ切り替わる動きの間隔の下限 (フレーム)。切り替えの動き (`leadFrames`) より長い */
export const FLIP_GAP = 18;

export function beforeAfterTiming(visual: Of<"beforeafter">, n: number): BeforeAfterTiming {
  const count = visual.rows.length;
  const rows = Array.from({ length: count }, (_, i) => 2 + i * STAGGER_FRAMES);
  // 前の行がすべて現れて、前が読めてから、後へ切り替える。最後の切り替えの動きが、文の中に収まる
  const first = rows[count - 1]! + MOTION_RULES.leadFrames + 4;
  const flips = spreadStarts(
    cueFrames(visual.cues, count, n, 0.4, 0.9),
    FLIP_GAP,
    first,
    Math.max(first, n - MOTION_RULES.leadFrames - 2),
    STAGGER_FRAMES,
  );
  return { rows, flips };
}

/** 今、後へ切り替わっている (または直前に切り替わった) 行の番号。まだなら -1 */
export function activeFlip(t: BeforeAfterTiming, frame: number): number {
  let active = -1;
  t.flips.forEach((at, i) => {
    if (frame >= at) active = i;
  });
  return active;
}

export interface BenefitsTiming {
  /** 項目が現れる (強くなる) フレーム。数があれば、同じ区間で数え上がる */
  items: number[];
}

/** 項目 1 つが現れ、数が数え上がるフレーム数 (主役の動き 1 つ) */
export const BENEFIT_FRAMES = 20;

export function benefitsTiming(visual: Of<"benefits">, n: number): BenefitsTiming {
  const count = visual.benefits.length;
  const items = spreadStarts(
    cueFrames(visual.cues, count, n, 0.05, 0.85),
    BENEFIT_FRAMES + 4,
    2,
    Math.max(2, n - BENEFIT_FRAMES - 2),
    BENEFIT_FRAMES / 2,
  );
  return { items };
}

/** 今の項目の番号 (まだ何も出ていなければ -1)。今の項目が強く、ほかは弱い */
export function activeBenefit(t: BenefitsTiming, frame: number): number {
  let active = -1;
  t.items.forEach((at, i) => {
    if (frame >= at) active = i;
  });
  return active;
}

export interface BrowserTiming {
  /** 枠が現れるフレーム */
  frame: number;
  /** アドレスが打ち込まれるフレーム */
  url: number;
  /** 画面の要素が現れるフレーム */
  tiles: number[];
  /** 最後の要素が押されるフレーム */
  click: number;
}

export function browserTiming(visual: Of<"browser">, n: number): BrowserTiming {
  const all = sequenceFrames(n, visual.tiles.length + 3, STAGGER_FRAMES, 18);
  return { frame: all[0]!, url: all[1]!, tiles: all.slice(2, -1), click: all[all.length - 1]! };
}

// ---- 動きのイベント ----

/** 1 つの場面の動きのイベント (フレーム順)。`n` は、その文の長さ (フレーム) */
export function sceneEvents(visual: RenderVisual | undefined, n: number): SceneEvent[] {
  const events: SceneEvent[] = [{ frame: 0, kind: "sceneStart" }];
  switch (visual?.component) {
    case "hook": {
      const t = hookTiming(n, visual.pattern);
      events.push({ frame: t.title, kind: "titleGlitch" });
      t.items.forEach((frame, index) => {
        const peak = index === t.items.length - 1;
        events.push({ frame, kind: peak && t.items.length > 1 ? "merge" : "nodeLit", index });
      });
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
      events.push({ frame: outroTiming(n).title, kind: "question" });
      break;
    }
    case "versus": {
      const t = versusTiming(visual, n);
      events.push({ frame: t.header, kind: "sideIn" });
      t.rows.forEach((frame, index) => events.push({ frame, kind: "rowIn", index }));
      t.verdicts.forEach((frame, index) => {
        if (frame !== undefined) events.push({ frame, kind: "verdict", index });
      });
      if (t.winner !== undefined) events.push({ frame: t.winner.at, kind: "crown" });
      break;
    }
    case "procedure": {
      const t = procedureTiming(visual, n);
      t.arrows.forEach((frame, index) => events.push({ frame, kind: "arrowGo", index }));
      t.stages.forEach((frame, index) => {
        if (index === 0) return;
        const last = index === t.stages.length - 1;
        events.push({ frame, kind: last ? "stageDone" : "stageOn", index });
      });
      break;
    }
    case "chart": {
      const t = chartTiming(visual, n);
      t.bars.forEach((frame, index) => events.push({ frame, kind: "itemIn", index }));
      if (t.peak !== undefined) events.push({ frame: t.peak, kind: "settle" });
      break;
    }
    case "snippet": {
      const t = snippetTiming(visual, n);
      t.lines.forEach((frame, index) => events.push({ frame, kind: "typeLine", index }));
      t.marks.forEach((frame, index) => events.push({ frame, kind: "hit", index }));
      break;
    }
    case "stack": {
      const t = stackTiming(visual, n);
      t.layers.forEach((frame, index) => events.push({ frame, kind: "itemIn", index }));
      events.push({ frame: t.focus, kind: "settle" });
      break;
    }
    case "timeline": {
      const t = timelineTiming(visual, n);
      t.points.forEach((frame, index) => {
        const last = index === t.points.length - 1;
        events.push({ frame, kind: last ? "settle" : "itemIn", index });
      });
      break;
    }
    case "beforeafter": {
      const t = beforeAfterTiming(visual, n);
      t.rows.forEach((frame, index) => events.push({ frame, kind: "itemIn", index }));
      t.flips.forEach((frame, index) => {
        const last = index === t.flips.length - 1;
        events.push({ frame, kind: last ? "settle" : "flip", index });
      });
      break;
    }
    case "benefits": {
      const t = benefitsTiming(visual, n);
      t.items.forEach((frame, index) => {
        const last = index === t.items.length - 1;
        events.push({ frame, kind: last ? "settle" : "itemIn", index });
      });
      break;
    }
    case "browser": {
      const t = browserTiming(visual, n);
      events.push({ frame: t.frame, kind: "itemIn" });
      events.push({ frame: t.url, kind: "typeLine" });
      t.tiles.forEach((frame, index) => events.push({ frame, kind: "itemIn", index }));
      events.push({ frame: t.click, kind: "hit" });
      break;
    }
    case "warning": {
      const t = warningTiming(visual, n);
      events.push({ frame: t.banner, kind: "alarm" });
      t.alerts.forEach((frame, index) => events.push({ frame, kind: "blink", index }));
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
      const t = hookTiming(n, visual.pattern);
      leads.push(lead(t.title, "題のグリッチ", TITLE_GLITCH_FRAMES));
      t.items.forEach((at, i) =>
        leads.push(
          lead(
            at,
            `表現の部品が現れる ${i}`,
            visual.pattern === "grid" && i === 1 ? GRID_ROWS_FRAMES : undefined,
          ),
        ),
      );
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
      leads.push(lead(outroTiming(n).title, "題の言葉が戻る", OUTRO_TITLE_IN));
      break;
    }
    case "versus": {
      const t = versusTiming(visual, n);
      leads.push(lead(t.header, "左右の見出しが現れる"));
      t.rows.forEach((at, i) => leads.push(lead(at, `行が埋まる ${i}`)));
      t.verdicts.forEach((at, i) => {
        if (at !== undefined) leads.push(lead(at, `勝ちが光る ${i}`));
      });
      if (t.winner !== undefined) leads.push(lead(t.winner.at, "勝ち越した側の枠が光る"));
      break;
    }
    case "procedure": {
      const t = procedureTiming(visual, n);
      // 最初の段は、場面の切り替えと一緒に現れる
      t.stages.forEach((at, i) => leads.push(lead(at, `段が強くなる ${i}`)));
      t.arrows.forEach((at, i) => leads.push(lead(at, `矢印が伸びる ${i}`, ARROW_FRAMES)));
      break;
    }
    case "chart": {
      const t = chartTiming(visual, n);
      t.bars.forEach((at, i) => leads.push(lead(at, `棒が伸びる ${i}`)));
      if (t.peak !== undefined) leads.push(lead(t.peak, "良い方の棒が光る"));
      break;
    }
    case "snippet": {
      const t = snippetTiming(visual, n);
      t.lines.forEach((at, i) => leads.push(lead(at, `行が打ち込まれる ${i}`, TYPE_FRAMES)));
      t.marks.forEach((at, i) => leads.push(lead(at, `要所が光る ${i}`)));
      break;
    }
    case "stack": {
      const t = stackTiming(visual, n);
      t.layers.forEach((at, i) => leads.push(lead(at, `層が積まれる ${i}`)));
      leads.push(lead(t.focus, "今の層が光る"));
      break;
    }
    case "timeline": {
      const t = timelineTiming(visual, n);
      t.points.forEach((at, i) => leads.push(lead(at, `点が進む ${i}`)));
      break;
    }
    case "beforeafter": {
      const t = beforeAfterTiming(visual, n);
      const rowsEnd = (t.rows[t.rows.length - 1] ?? 0) + MOTION_RULES.leadFrames;
      leads.push({ start: t.rows[0] ?? 0, end: rowsEnd, label: "表の行が現れる" });
      t.flips.forEach((at, i) => leads.push(lead(at, `行が後へ切り替わる ${i}`)));
      break;
    }
    case "benefits": {
      const t = benefitsTiming(visual, n);
      t.items.forEach((at, i) => leads.push(lead(at, `項目が現れる ${i}`, BENEFIT_FRAMES)));
      break;
    }
    case "browser": {
      const t = browserTiming(visual, n);
      leads.push(lead(t.frame, "枠が現れる"));
      leads.push(lead(t.url, "アドレスが打ち込まれる"));
      t.tiles.forEach((at, i) => leads.push(lead(at, `要素が現れる ${i}`)));
      leads.push(lead(t.click, "要素が押される"));
      break;
    }
    case "warning": {
      const t = warningTiming(visual, n);
      leads.push(lead(t.banner, "見出しが出る"));
      t.alerts.forEach((at, i) => leads.push(lead(at, `点滅 ${i}`, t.blink)));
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
    [
      "hook",
      "network",
      "mechanism",
      "counter",
      "outro",
      "versus",
      "procedure",
      "warning",
      "chart",
      "snippet",
      "stack",
      "timeline",
      "beforeafter",
      "benefits",
      "browser",
    ].includes(segment.visual?.component ?? ""),
  );
}
