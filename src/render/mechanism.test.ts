import { describe, expect, it } from "vitest";
import { mechanismProblem, mechanismSeed, resolveMechanisms, stepSubjects } from "./mechanism.js";
import { AUTH, PIPELINE, TRAINING } from "./mechanism-testing.js";
import { Scene, type MechanismActor, type MechanismStep, type MechanismVisual } from "./scene.js";

const mech = (
  lineId: string,
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
): Scene => Scene.parse({ component: "mechanism", lineId, actors, steps, caption: "テロップ" });

const scenesOf = (...list: Scene[]): Map<string, Scene> =>
  new Map(list.map((scene) => [scene.lineId, scene]));

describe("mechanismProblem: 図の決まり", () => {
  it("性質の違う 3 つの図は通る", () => {
    for (const fixture of [TRAINING, PIPELINE, AUTH]) {
      expect(mechanismProblem(fixture.actors, fixture.steps)).toBeUndefined();
    }
  });

  it("手順が空・ものが足りない・上限を超える図は断る", () => {
    expect(mechanismProblem(AUTH.actors, [])).toMatch(/手順が空/);
    expect(mechanismProblem(AUTH.actors.slice(0, 1), AUTH.steps)).toMatch(/2 個に満たない/);
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, icon: "box", label: "x" }));
    expect(mechanismProblem(seven, AUTH.steps)).toMatch(/6 個を超えて/);
    const many = [...PIPELINE.steps, PIPELINE.steps[0]!];
    expect(mechanismProblem(PIPELINE.actors, many)).toMatch(/6 個を超えて/);
  });

  it("ものにない id を指す手順は断る", () => {
    const steps: MechanismStep[] = [{ verb: "send", from: "user", to: "nobody", lineId: "b1" }];
    expect(mechanismProblem(AUTH.actors, steps)).toMatch(/nobody/);
    const targets: MechanismStep[] = [
      { verb: "broadcast", from: "user", targets: ["ghost"], lineId: "b1" },
    ];
    expect(mechanismProblem(AUTH.actors, targets)).toMatch(/ghost/);
  });

  it("動きごとに必要な項目が無い手順・同じものどうしの手順は断る", () => {
    const bad = (step: Omit<MechanismStep, "lineId">) =>
      mechanismProblem(AUTH.actors, [{ ...step, lineId: "b1" }]);
    expect(bad({ verb: "send", from: "user" })).toMatch(/from と to/);
    expect(bad({ verb: "broadcast", from: "user" })).toMatch(/from と targets/);
    expect(bad({ verb: "merge", to: "app" })).toMatch(/targets と to/);
    expect(bad({ verb: "compare", from: "user" })).toMatch(/2 つ以上/);
    expect(bad({ verb: "highlight" })).toMatch(/from・to・targets/);
    expect(bad({ verb: "repeat" })).toMatch(/前の手順がない/);
    expect(bad({ verb: "send", from: "app", to: "app" })).toMatch(/同じ/);
  });
});

describe("stepSubjects: 手順の主役", () => {
  it("配る・分けるは from、集める・合わせるは to、そのほかは出てくるもの全部", () => {
    expect(
      stepSubjects({ verb: "broadcast", from: "a", targets: ["b", "c"], lineId: "x" }),
    ).toEqual(["a"]);
    expect(stepSubjects({ verb: "merge", targets: ["b", "c"], to: "a", lineId: "x" })).toEqual([
      "a",
    ]);
    expect(stepSubjects({ verb: "process", targets: ["b", "c"], lineId: "x" })).toEqual(["b", "c"]);
  });
});

describe("resolveMechanisms: 続く文のまとめ方", () => {
  const lines = ["h", "b1", "b2", "b3", "o"];

  it("actors を持つ場面で図が始まり、続く文の場面は前の図を引き継ぐ (手順は文ごとに分かれる)", () => {
    const scenes = scenesOf(
      mech("b1", AUTH.actors, AUTH.steps),
      mech("b2", [], []),
      mech("b3", [], []),
    );
    const { visuals, problems, runs } = resolveMechanisms(lines, scenes);
    expect(problems.size).toBe(0);
    expect(runs).toHaveLength(1);
    expect([...visuals.keys()]).toEqual(["b1", "b2", "b3"]);
    const [v1, v2, v3] = ["b1", "b2", "b3"].map((id) => visuals.get(id)!) as [
      MechanismVisual,
      MechanismVisual,
      MechanismVisual,
    ];
    // 図 (ものと手順の全部) は 3 文で同じ。描き直さない
    expect(v2.actors).toBe(v1.actors);
    expect(v3.steps).toEqual(v1.steps);
    expect(v1.continued).toBeUndefined();
    expect(v2.continued).toBe(true);
    expect([v1.before, v2.before, v3.before]).toEqual([undefined, 2, 4]);
    expect([v1, v2, v3].map((v) => v.lineId)).toEqual(["b1", "b2", "b3"]);
  });

  it("続きの場面が持つ手順も、図に足される。手順は文の順に並ぶ", () => {
    const steps = AUTH.steps;
    const scenes = scenesOf(
      mech(
        "b1",
        AUTH.actors,
        steps.filter((s) => s.lineId === "b1"),
      ),
      mech(
        "b2",
        [],
        steps.filter((s) => s.lineId === "b2"),
      ),
      mech(
        "b3",
        [],
        steps.filter((s) => s.lineId === "b3"),
      ),
    );
    const { visuals } = resolveMechanisms(lines, scenes);
    expect(visuals.get("b3")!.steps.map((s) => s.lineId)).toEqual([
      "b1",
      "b1",
      "b2",
      "b2",
      "b3",
      "b3",
    ]);
    // 後ろの文の手順を前の場面に書いても、文の順に直る
    const swapped = scenesOf(
      mech("b1", AUTH.actors, [...steps].reverse()),
      mech("b2", [], []),
      mech("b3", [], []),
    );
    expect(
      resolveMechanisms(lines, swapped)
        .visuals.get("b1")!
        .steps.map((s) => s.lineId),
    ).toEqual(["b1", "b1", "b2", "b2", "b3", "b3"]);
  });

  it("間に別の型の文が入ると、図は途切れ、新しい図が始まる。actors があれば新しい図", () => {
    const scenes = scenesOf(
      mech(
        "b1",
        AUTH.actors,
        AUTH.steps.filter((s) => s.lineId === "b1"),
      ),
      Scene.parse({ component: "points", lineId: "b2", items: ["あ", "い"] }),
      mech("b3", [], []),
    );
    const { problems, visuals } = resolveMechanisms(lines, scenes);
    expect([...visuals.keys()]).toEqual(["b1"]);
    expect(problems.get("b3")).toMatch(/ものがない/);

    const again = scenesOf(
      mech(
        "b1",
        AUTH.actors,
        AUTH.steps.filter((s) => s.lineId === "b1"),
      ),
      mech(
        "b2",
        PIPELINE.actors,
        PIPELINE.steps
          .filter((s) => s.lineId === "b2" || s.lineId === "p1")
          .map((s) => ({ ...s, lineId: "b2" })),
      ),
    );
    const resolved = resolveMechanisms(lines, again);
    expect(resolved.runs).toHaveLength(2);
    expect(resolved.visuals.get("b2")!.continued).toBeUndefined();
  });

  it("文にない lineId の手順があれば図にしない。文を外した Shorts では、その手順だけ外す", () => {
    const scenes = scenesOf(
      mech("b1", AUTH.actors, AUTH.steps),
      mech("b2", [], []),
      mech("b3", [], []),
    );
    const strict = resolveMechanisms(["h", "b1", "b2", "o"], scenes);
    expect(strict.problems.get("b1")).toMatch(/b3/);
    expect(strict.failed).toHaveLength(1);
    expect(strict.failed[0]!.lineIds).toEqual(["b1", "b2"]);

    const lenient = resolveMechanisms(["h", "b1", "b2", "o"], scenes, { dropMissing: true });
    expect(lenient.problems.size).toBe(0);
    expect(lenient.visuals.get("b2")!.steps).toHaveLength(4);

    // 手順がすべて外れるときは、図にしない
    const onlyLast = scenesOf(
      mech(
        "b1",
        AUTH.actors,
        AUTH.steps.filter((s) => s.lineId === "b3"),
      ),
    );
    expect(resolveMechanisms(["b1"], onlyLast, { dropMissing: true }).problems.get("b1")).toMatch(
      /手順が空/,
    );
  });
});

describe("mechanismSeed: 題材ごとの決まった乱数", () => {
  it("同じ題材は同じ値で、題材が違えば値が違う", () => {
    expect(mechanismSeed(AUTH.actors)).toBe(mechanismSeed([...AUTH.actors]));
    const seeds = new Set([TRAINING, PIPELINE, AUTH].map((f) => mechanismSeed(f.actors)));
    expect(seeds.size).toBe(3);
  });
});
