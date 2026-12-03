import { describe, expect, it } from "vitest";
import { chooseMechanismLayout, edgeBend, mechanismLayout } from "./mechanism-layout.js";
import { AUTH, PIPELINE, TRAINING } from "./mechanism-testing.js";
import type { MechanismActor, MechanismStep } from "./scene.js";
import { textWidth } from "./subtitle.js";

/** 縦の Shorts で、図に使える領域のおよその大きさ */
const W = 940;
const H = 1180;

const actors = (n: number, group?: (i: number) => number | undefined): MechanismActor[] =>
  Array.from({ length: n }, (_, i) => {
    const g = group?.(i);
    return {
      id: `a${i}`,
      icon: "box",
      label: "ラベル八字ですよ",
      ...(g === undefined ? {} : { group: g }),
    };
  });
const chain = (n: number): MechanismStep[] =>
  Array.from({ length: n - 1 }, (_, i) => ({
    verb: "send" as const,
    from: `a${i}`,
    to: `a${i + 1}`,
    lineId: "x",
  }));

describe("配置の型の選び方", () => {
  it("1 つのものが手順のほとんどに出て、周りが同じ仲間なら、中心 + 周り (中心は主役)", () => {
    const choice = chooseMechanismLayout(TRAINING.actors, TRAINING.steps);
    expect(choice).toEqual({ kind: "hub", hub: 0 });
  });

  it("組が 2 種類以上に分かれていれば、上下の層", () => {
    expect(chooseMechanismLayout(AUTH.actors, AUTH.steps).kind).toBe("layers");
  });

  it("組がなく、順につながるなら、流れ", () => {
    expect(chooseMechanismLayout(PIPELINE.actors, PIPELINE.steps).kind).toBe("flow");
  });

  it("ものが 3 つ以下なら、中心があっても流れ。中心の手順が 8 割に満たなければ中心にしない", () => {
    const three = actors(3);
    expect(chooseMechanismLayout(three, chain(3)).kind).toBe("flow");
    expect(chooseMechanismLayout(actors(5), chain(5)).kind).toBe("flow");
  });

  it("中心の周りの組が分かれていれば、中心にせず層にする", () => {
    const a = actors(4, (i) => (i === 0 ? 0 : i === 1 ? 1 : 2));
    const steps: MechanismStep[] = [1, 2, 3].map((i) => ({
      verb: "send",
      from: "a0",
      to: `a${i}`,
      lineId: "x",
    }));
    expect(chooseMechanismLayout(a, steps).kind).toBe("layers");
  });
});

describe("配置の計算", () => {
  const cases: [string, MechanismActor[], MechanismStep[]][] = [
    ["分散学習", TRAINING.actors, TRAINING.steps],
    ["パイプライン", PIPELINE.actors, PIPELINE.steps],
    ["認証", AUTH.actors, AUTH.steps],
    ...[2, 3, 4, 5, 6].flatMap((n): [string, MechanismActor[], MechanismStep[]][] => [
      [`流れ ${n}`, actors(n), chain(n)],
      [`層 ${n}`, actors(n, (i) => (i < n / 2 ? 0 : 1)), chain(n)],
      [
        `中心 ${n}`,
        actors(n, (i) => (i === 0 ? 0 : 1)),
        Array.from({ length: n - 1 }, (_, i) => ({
          verb: "send" as const,
          from: "a0",
          to: `a${i + 1}`,
          lineId: "x",
        })),
      ],
    ]),
  ];

  it.each(cases)("%s: 円とラベルは領域に収まり、ものどうしは重ならない", (_name, a, steps) => {
    const layout = mechanismLayout(a, steps, W, H);
    expect(layout.positions).toHaveLength(a.length);
    a.forEach((actor, i) => {
      const p = layout.positions[i]!;
      const labelHalf = (textWidth(actor.label) * layout.labelSize) / 2;
      expect(p.x - Math.max(layout.radius, labelHalf)).toBeGreaterThanOrEqual(0);
      expect(p.x + Math.max(layout.radius, labelHalf)).toBeLessThanOrEqual(W);
      expect(p.y - layout.radius - layout.topReserve).toBeGreaterThanOrEqual(0);
      expect(p.y + layout.radius + layout.labelHeight).toBeLessThanOrEqual(H);
    });
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        const d = Math.hypot(
          layout.positions[i]!.x - layout.positions[j]!.x,
          layout.positions[i]!.y - layout.positions[j]!.y,
        );
        expect(d).toBeGreaterThan(layout.radius * 2);
      }
    }
    expect(layout.labelSize).toBeGreaterThanOrEqual(22);
  });

  it("同じ入力は同じ配置になる。題材 (ものの名前) が違えば、周りの角度が少し変わる", () => {
    const one = mechanismLayout(TRAINING.actors, TRAINING.steps, W, H);
    expect(mechanismLayout(TRAINING.actors, TRAINING.steps, W, H)).toEqual(one);
    const renamed = TRAINING.actors.map((actor) => ({ ...actor, label: `${actor.label}2` }));
    const other = mechanismLayout(renamed, TRAINING.steps, W, H);
    expect(other.positions[1]).not.toEqual(one.positions[1]);
  });

  it("中心の配置では、中心のものが領域の中ほどにある", () => {
    const layout = mechanismLayout(TRAINING.actors, TRAINING.steps, W, H);
    expect(layout.hub).toBe(0);
    expect(layout.positions[0]!.x).toBeCloseTo(W / 2, 0);
  });

  it("層の配置では、同じ組は同じ高さで、組の番号が小さいほど上", () => {
    const layout = mechanismLayout(AUTH.actors, AUTH.steps, W, H);
    const [user, app, auth, api] = layout.positions;
    expect(user!.y).toBeLessThan(app!.y);
    expect(app!.y).toBeLessThan(auth!.y);
    expect(auth!.y).toBe(api!.y);
  });

  it("流れの配置では、4 つまでは手順に出る順に、上から下の縦 1 本に並ぶ", () => {
    for (const n of [2, 3, 4]) {
      const layout = mechanismLayout(actors(n), chain(n), W, H);
      layout.positions.forEach((p, i) => {
        expect(p.x).toBeCloseTo(layout.positions[0]!.x, 5);
        if (i > 0) expect(p.y).toBeGreaterThan(layout.positions[i - 1]!.y);
      });
    }
  });

  it("流れの配置で 5 つ以上は Z: 段の中は左から右、次の段は左へ戻る (蛇行しない)", () => {
    for (const n of [5, 6]) {
      const layout = mechanismLayout(actors(n), chain(n), W, H);
      const p = layout.positions;
      for (let k = 0; k + 1 < n; k += 2) expect(p[k]!.x).toBeLessThan(p[k + 1]!.x);
      for (let k = 1; k + 1 < n; k += 2) {
        expect(p[k + 1]!.x).toBeLessThan(p[k]!.x);
        expect(p[k + 1]!.y).toBeGreaterThan(p[k]!.y);
      }
      // 段ごとに、左の列・右の列がそろっている
      expect(p[2]!.x).toBeCloseTo(p[0]!.x, 5);
      if (n === 6) expect(p[5]!.x).toBeCloseTo(p[1]!.x, 5);
    }
  });
});

describe("edgeBend: 線の曲がり", () => {
  it("間にものがなければ曲げず、逆向きの線があれば少し曲げる", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 400, y: 0 };
    expect(edgeBend(a, b, [], 80)).toBe(0);
    expect(edgeBend(a, b, [], 80, true)).not.toBe(0);
  });

  it("間に別のものがあれば、反対側へ曲げて避ける", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 400, y: 0 };
    const above = edgeBend(a, b, [{ x: 200, y: -10 }], 80);
    const below = edgeBend(a, b, [{ x: 200, y: 10 }], 80);
    expect(above).not.toBe(0);
    expect(Math.sign(above)).toBe(-Math.sign(below));
  });
});
