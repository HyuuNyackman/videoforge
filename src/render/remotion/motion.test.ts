import { describe, expect, it } from "vitest";
import type { RenderVisual } from "../schema.js";
import { pushesIn, wipesIn } from "./motion.js";

const counter: RenderVisual = { component: "counter", value: 1, unit: "個", chips: [] };
const hook: RenderVisual = { component: "hook", removed: [], lit: [{ icon: "box", label: "a" }] };
const mechanism = (continued?: boolean): RenderVisual => ({
  component: "mechanism",
  actors: [
    { id: "a", icon: "box", label: "a" },
    { id: "b", icon: "box", label: "b" },
  ],
  steps: [{ verb: "send", from: "a", to: "b", lineId: "x" }],
  lineId: "x",
  ...(continued === true ? { continued } : {}),
});

describe("場面の画面の動き", () => {
  it("数字の場面は、走査線の切り替えも寄りも付けず、画面を動かさない", () => {
    expect(wipesIn(counter)).toBe(false);
    expect(pushesIn(counter)).toBe(false);
  });

  it("つかみは、走査線で現れ、ゆっくり寄る", () => {
    expect(wipesIn(hook)).toBe(true);
    expect(pushesIn(hook)).toBe(true);
  });

  it("仕組みは、図の始めだけ走査線で現れる。続きの文は図を残し、寄りは自分のカメラが行う", () => {
    expect(wipesIn(mechanism())).toBe(true);
    expect(wipesIn(mechanism(true))).toBe(false);
    expect(pushesIn(mechanism())).toBe(false);
  });
});
