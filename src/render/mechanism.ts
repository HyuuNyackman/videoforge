import type { MechanismActor, MechanismStep, MechanismVisual, Scene } from "./scene.js";
import { MECH_ACTORS_MAX, MECH_ACTORS_MIN, MECH_STEPS_MAX } from "./scene.js";

// 仕組みの場面 (`mechanism`) の、手順の決まりと、続きの文のまとめ方。純粋な計算で、描画なしで確かめられる。

type MechanismSceneOf = Extract<Scene, { component: "mechanism" }>;

/** 手順に出てくる、ものの id (出てくる順、重なりなし) */
export function stepActors(step: MechanismStep): string[] {
  const ids = [step.from, ...(step.targets ?? []), step.to].filter(
    (id): id is string => id !== undefined,
  );
  return [...new Set(ids)];
}

/**
 * 手順の「主役」(動きの中心になるもの)。
 * 配る・分けるは `from`、集める・合わせるは `to`、そのほかは出てくるもの全部。
 */
export function stepSubjects(step: MechanismStep): string[] {
  switch (step.verb) {
    case "broadcast":
    case "split":
      return step.from === undefined ? [] : [step.from];
    case "gather":
    case "merge":
      return step.to === undefined ? [] : [step.to];
    default:
      return stepActors(step);
  }
}

/** 動きごとに、必要な項目が揃っているか。揃っていなければ理由 */
function shapeProblem(step: MechanismStep, index: number): string | undefined {
  const { verb, from, to, targets } = step;
  const need = (ok: boolean, what: string): string | undefined =>
    ok ? undefined : `${verb} には ${what} が要ります`;
  switch (verb) {
    case "send":
      return need(from !== undefined && to !== undefined, "from と to");
    case "broadcast":
    case "split":
      return need(from !== undefined && targets !== undefined, "from と targets");
    case "gather":
    case "merge":
      return need(to !== undefined && targets !== undefined, "targets と to");
    case "compare":
      return need(stepActors(step).length >= 2, "2 つ以上のもの (targets か from と to)");
    case "repeat":
      return index === 0 ? "repeat は、前の手順がないと使えません" : undefined;
    default:
      return need(stepActors(step).length >= 1, "from・to・targets のどれか");
  }
}

/**
 * 図の決まりを見て、問題があれば理由を返す。
 * - ものは 2〜6 個で、id が重ならない。手順は 1〜6 個。
 * - 手順が出すものの id は、すべて `actors` にある。`from` と `to` は同じにしない。
 * - 動きごとに必要な項目が揃っている。
 */
export function mechanismProblem(
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
): string | undefined {
  if (actors.length < MECH_ACTORS_MIN) return `ものが ${MECH_ACTORS_MIN} 個に満たない`;
  if (actors.length > MECH_ACTORS_MAX) return `ものが ${MECH_ACTORS_MAX} 個を超えている`;
  const ids = new Set(actors.map((actor) => actor.id));
  if (ids.size !== actors.length) return "ものの id が重なっている";
  if (steps.length === 0) return "手順が空";
  if (steps.length > MECH_STEPS_MAX) return `手順が ${MECH_STEPS_MAX} 個を超えている`;
  for (const [i, step] of steps.entries()) {
    for (const id of stepActors(step)) {
      if (!ids.has(id)) return `手順 ${i + 1} が、ものにない id (${id}) を指している`;
    }
    if (step.from !== undefined && step.from === step.to) {
      return `手順 ${i + 1} の from と to が同じ`;
    }
    if (step.targets !== undefined && step.from !== undefined && step.targets.includes(step.from)) {
      return `手順 ${i + 1} の targets に from が入っている`;
    }
    const shape = shapeProblem(step, i);
    if (shape !== undefined) return `手順 ${i + 1}: ${shape}`;
  }
  return undefined;
}

/** 図の続きとして並ぶ、語りの文の場面のまとまり */
export interface MechanismRun {
  /** この図を出す文の id (語りの順) */
  lineIds: string[];
  actors: MechanismActor[];
  /** 全部の文の手順 (文の順に並べ替えてある) */
  steps: MechanismStep[];
}

export interface ResolvedMechanisms {
  /** 文の id から、その文で出す図 */
  visuals: Map<string, MechanismVisual>;
  /** 図にできなかった文の id から、理由 (呼ぶ側が、network か points に替える) */
  problems: Map<string, string>;
  /** 図にできなかったまとまり (文と、元の場面のデータ。呼ぶ側が予備の場面にする) */
  failed: {
    lineIds: string[];
    actors: MechanismActor[];
    steps: MechanismStep[];
    problem: string;
  }[];
  runs: MechanismRun[];
}

/**
 * 語りの順の文 `lineIds` と、文ごとの場面から、仕組みの図を決める。
 * - 続く文の `mechanism` の場面は、1 つの図にまとまる。`actors` を持つ場面で、新しい図が始まる。
 * - 図の手順は、場面ごとの手順を、文の順に並べたもの。手順の `lineId` は、その図の文のどれかにする。
 * - 図に問題があれば、その図の文はすべて `problems` に入れる (図にしない)。
 * - `dropMissing` なら、図の文にない `lineId` の手順は外す (Shorts を縮めて文を外したとき)。
 *   外れた手順だけで図が空になるときは、問題にする。
 */
export function resolveMechanisms(
  lineIds: readonly string[],
  scenes: ReadonlyMap<string, Scene>,
  options: { dropMissing?: boolean } = {},
): ResolvedMechanisms {
  const runs: { lineIds: string[]; scenes: MechanismSceneOf[] }[] = [];
  for (const lineId of lineIds) {
    const scene = scenes.get(lineId);
    if (scene?.component !== "mechanism") {
      runs.push({ lineIds: [], scenes: [] });
      continue;
    }
    const last = runs[runs.length - 1];
    if (last === undefined || last.lineIds.length === 0 || scene.actors.length > 0) {
      runs.push({ lineIds: [lineId], scenes: [scene] });
    } else {
      last.lineIds.push(lineId);
      last.scenes.push(scene);
    }
  }

  const visuals = new Map<string, MechanismVisual>();
  const problems = new Map<string, string>();
  const failed: ResolvedMechanisms["failed"] = [];
  const resolved: MechanismRun[] = [];
  for (const run of runs) {
    if (run.lineIds.length === 0) continue;
    const head = run.scenes[0]!;
    const order = new Map(run.lineIds.map((id, i) => [id, i]));
    const all = run.scenes.flatMap((scene) => scene.steps);
    const present = all.filter((step) => order.has(step.lineId));
    const steps = (options.dropMissing === true ? present : all)
      .map((step, i) => ({ step, i }))
      .sort(
        (a, b) =>
          (order.get(a.step.lineId) ?? Number.MAX_SAFE_INTEGER) -
            (order.get(b.step.lineId) ?? Number.MAX_SAFE_INTEGER) || a.i - b.i,
      )
      .map(({ step }) => step);
    const missing = steps.find((step) => !order.has(step.lineId));
    const problem =
      head.actors.length === 0
        ? "図を始める場面に、ものがない"
        : missing !== undefined
          ? `手順の lineId (${missing.lineId}) が、この図の文にない`
          : mechanismProblem(head.actors, steps);
    if (problem !== undefined) {
      for (const id of run.lineIds) problems.set(id, problem);
      failed.push({ lineIds: run.lineIds, actors: head.actors, steps: all, problem });
      continue;
    }
    resolved.push({ lineIds: run.lineIds, actors: head.actors, steps });
    run.lineIds.forEach((id, i) => {
      const before = steps.filter((step) => (order.get(step.lineId) ?? 0) < i).length;
      visuals.set(id, {
        component: "mechanism",
        actors: head.actors,
        steps,
        lineId: id,
        ...(i > 0 ? { continued: true } : {}),
        ...(before > 0 ? { before } : {}),
      });
    });
  }
  return { visuals, problems, failed, runs: resolved };
}

/** 題材ごとに決まる乱数の元 (ものの id とラベルから)。同じ題材は、いつ描いても同じ */
export function mechanismSeed(actors: readonly MechanismActor[]): number {
  let hash = 2166136261;
  for (const actor of actors) {
    for (const ch of `${actor.id}:${actor.label}|`) {
      hash ^= ch.codePointAt(0) ?? 0;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  }
  return hash >>> 0;
}
