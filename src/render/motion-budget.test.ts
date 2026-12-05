import { describe, expect, it } from "vitest";
import { AUTH, PIPELINE, TRAINING } from "./mechanism-testing.js";
import { MOTION_RULES, describeLeads, maxConcurrentLeads } from "./motion-rules.js";
import type { RenderVisual } from "./schema.js";
import type { MechanismActor, MechanismStep } from "./scene.js";
import { sceneLeads } from "./scene-timing.js";

// 各場面で、同時に動く主役の動きが上限 (`MOTION_RULES.maxLeads`) を超えないことを、動きの時刻の表で確かめる。

const hook: RenderVisual = {
  component: "hook",
  removed: [
    { icon: "box", label: "手作業" },
    { icon: "box", label: "古い方式" },
    { icon: "box", label: "長い待ち" },
  ],
  lit: [
    { icon: "zap", label: "自動" },
    { icon: "zap", label: "速い" },
    { icon: "zap", label: "安い" },
  ],
  title: "新しい仕組み",
};
const network: RenderVisual = {
  component: "network",
  nodes: [
    { icon: "server", label: "サーバー" },
    { icon: "laptop", label: "PC1", group: 1 },
    { icon: "laptop", label: "PC2", group: 1 },
    { icon: "laptop", label: "PC3", group: 1 },
  ],
  flows: [
    { from: 0, to: 1, label: "モデル" },
    { from: 0, to: 2, label: "モデル" },
    { from: 3, to: 0, label: "差分" },
  ],
  reject: true,
  merge: true,
};
const counter: RenderVisual = {
  component: "counter",
  value: 2500,
  unit: "億個",
  chips: ["増えた", "最大", "最新"],
};
const outro: RenderVisual = { component: "outro", question: "あなたならどう使いますか" };
const versus: RenderVisual = {
  component: "versus",
  left: { icon: "terminal", label: "新ツール" },
  right: { icon: "terminal", label: "従来" },
  rows: [
    { label: "速さ", left: "速い", right: "ふつう", win: "left" },
    { label: "設定", left: "不要", right: "必要", win: "left" },
    { label: "拡張", left: "少ない", right: "豊富", win: "right" },
    { label: "価格", left: "無料", right: "無料" },
  ],
};
const procedure: RenderVisual = {
  component: "procedure",
  stages: ["入れる", "設定する", "動かす", "確かめる", "広げる"].map((label) => ({
    icon: "box",
    label,
  })),
};
const warning: RenderVisual = {
  component: "warning",
  alerts: ["鍵を公開しない", "権限は最小に", "更新を止めない", "ログを残す"].map((label) => ({
    label,
  })),
};
const mechanism = (
  fixture: { actors: MechanismActor[]; steps: MechanismStep[] },
  continued = false,
): RenderVisual => ({
  component: "mechanism",
  actors: fixture.actors,
  steps: fixture.steps,
  lineId: fixture.steps[0]!.lineId,
  ...(continued ? { continued: true, before: 0 } : {}),
});

const LENGTHS = [45, 60, 90, 120, 180, 240, 360, 600];

describe("主役の動きの予算", () => {
  const visuals: [string, RenderVisual][] = [
    ["つかみ", hook],
    ["つかみ (安全)", { ...hook, pattern: "shield" }],
    ["つかみ (速度)", { ...hook, pattern: "speed" }],
    ["つかみ (データ)", { ...hook, pattern: "grid" }],
    ["つかみ (つながり)", { ...hook, pattern: "network" }],
    ["つかみ (CI)", { ...hook, pattern: "pipeline" }],
    ["つかみ (AI)", { ...hook, pattern: "ai" }],
    ["つかみ (予備)", { ...hook, pattern: "dots" }],
    ["つながりと通信", network],
    ["数字", counter],
    ["締め", outro],
    ["比べる", versus],
    ["手順", procedure],
    ["警告", warning],
    ["仕組み (分散学習)", mechanism(TRAINING)],
    ["仕組み (CI)", mechanism(PIPELINE)],
    ["仕組み (認証)", mechanism(AUTH)],
    ["仕組み (続きの文)", mechanism(AUTH, true)],
  ];

  for (const [name, visual] of visuals) {
    it(`${name}: 同時に動く主役は ${MOTION_RULES.maxLeads} つ以下`, () => {
      for (const n of LENGTHS) {
        const leads = sceneLeads(visual, n);
        expect(leads.length).toBeGreaterThan(0);
        expect(maxConcurrentLeads(leads), `n=${n}\n${describeLeads(leads)}`).toBeLessThanOrEqual(
          MOTION_RULES.maxLeads,
        );
      }
    });
  }

  it("動きの時刻の表は、始まりの順に、そのとき動く数を添える", () => {
    const table = describeLeads(sceneLeads(counter, 240));
    expect(table).toMatch(/数え上がる/);
    expect(table.split("\n")[0]).toMatch(/同時 1/);
  });
});
