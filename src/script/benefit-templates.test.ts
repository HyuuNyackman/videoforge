import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { BEFORE_AFTER_RATIO_MAX, BEFORE_AFTER_SLACK } from "../render/scene.js";
import { buildShorts } from "../timeline/build.js";
import { checkScenes } from "./check.js";
import { normalizeScenes } from "./scene.js";

describe("見本 (Docker VMM)", () => {
  const load = async () => {
    const raw: unknown = JSON.parse(
      await readFile("fixtures/shorts-scenes/benefit-docker-vmm.json", "utf8"),
    );
    const normalized = normalizeScenes(raw);
    return { normalized, script: Script.parse(normalized.value) };
  };

  it("警告なしに読め、場面の使い分けの検査を通る", async () => {
    const { normalized, script } = await load();
    expect(normalized.warnings).toEqual([]);
    expect((script.shorts.scenes ?? []).map((s) => s.component)).toEqual([
      "hook",
      "beforeafter",
      "benefits",
      "outro",
    ]);
    expect(checkScenes(script)).toEqual([]);
  });

  it("前と後の前後の字数の差は 1.5 倍以内で、語りの位置が描画の入力に入る", async () => {
    const { script } = await load();
    const scene = script.shorts.scenes!.find((s) => s.component === "beforeafter")!;
    if (scene.component !== "beforeafter") throw new Error("前と後ではありません");
    for (const row of scene.rows) {
      const a = [...row.before].length;
      const b = [...row.after].length;
      const ok =
        Math.abs(a - b) <= BEFORE_AFTER_SLACK ||
        Math.max(a, b) <= Math.min(a, b) * BEFORE_AFTER_RATIO_MAX;
      expect(ok).toBe(true);
    }
    const lines = [
      ...script.sections.flatMap((s) => s.lines),
      script.shorts.hook,
      script.shorts.outro,
    ];
    const durations = new Map(lines.map((l) => [l.id, [...l.text].length * 200]));
    const built = buildShorts(script, durations, { lineMs: 150, sectionMs: 150 }, 90_000);
    const visuals = built.timeline!.segments.map((s) => s.visual);
    const ba = visuals.find((v) => v?.component === "beforeafter");
    const ben = visuals.find((v) => v?.component === "benefits");
    expect(ba?.component === "beforeafter" && ba.cues?.length).toBe(3);
    expect(ben?.component === "benefits" && ben.cues?.length).toBe(5);
  });
});

describe("メリットの数は語りと照らす", () => {
  const base = (value: number) => ({
    schemaVersion: 1,
    speakers: [{ id: "narrator", role: "解説役 (AI)" }],
    pronunciations: [],
    topicKey: "t/x",
    sections: [
      {
        id: "s1",
        role: "detail",
        heading: "利点",
        visual: { component: "bullets", items: ["a", "b"] },
        lines: [
          {
            id: "l1",
            speaker: "narrator",
            text: "検索が約 7 倍速くなり、分離性も安定性も高まります。",
          },
        ],
      },
    ],
    shorts: {
      sectionIds: ["s1"],
      hook: { id: "h", speaker: "narrator", text: "はじまりです。" },
      outro: { id: "o", speaker: "narrator", text: "おわりです。" },
      scenes: [
        {
          lineId: "l1",
          component: "benefits",
          benefits: [
            {
              icon: "zap",
              head: "速さ",
              text: "検索が速い",
              stat: { value, unit: "倍", approx: true },
            },
            { icon: "shield", head: "分離性", text: "分けて動く" },
            { icon: "check", head: "安定性", text: "安定する" },
          ],
        },
      ],
    },
  });

  it("語りに出る数はそのまま残る", () => {
    const { value, warnings } = normalizeScenes(base(7));
    expect(warnings.filter((w) => w.includes("数を外しました"))).toEqual([]);
    const scene = (value as { shorts: { scenes: { benefits: { stat?: unknown }[] }[] } }).shorts
      .scenes[0]!;
    expect(scene.benefits[0]!.stat).toEqual({ value: 7, unit: "倍", approx: true });
  });

  it("語りにない数は、項目は残して数だけ外す", () => {
    const { value, warnings } = normalizeScenes(base(70));
    expect(warnings.some((w) => w.includes("数を外しました"))).toBe(true);
    const scene = (
      value as { shorts: { scenes: { component: string; benefits: { stat?: unknown }[] }[] } }
    ).shorts.scenes.find((s) => s.component === "benefits")!;
    expect(scene.benefits).toHaveLength(3);
    expect(scene.benefits[0]!.stat).toBeUndefined();
  });
});
