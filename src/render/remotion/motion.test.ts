import { describe, expect, it } from "vitest";
import type { RenderVisual } from "../schema.js";
import * as motion from "./motion.js";
import { wipesIn } from "./motion.js";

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
  it("数字の場面は、走査線の切り替えを付けず、画面を動かさない", () => {
    expect(wipesIn(counter)).toBe(false);
  });

  it("つかみは、走査線を待たず、題を最初から出す", () => {
    expect(wipesIn(hook)).toBe(false);
  });

  it("仕組みは、図の始めだけ走査線で現れる。続きの文は図を残す", () => {
    expect(wipesIn(mechanism())).toBe(true);
    expect(wipesIn(mechanism(true))).toBe(false);
  });

  it("雰囲気のための寄りは持たない (カメラは、収まらない図を追うときだけ)", () => {
    expect(Object.keys(motion)).not.toContain("pushesIn");
    expect(Object.keys(motion)).not.toContain("PUSH_SCALE");
  });
});
