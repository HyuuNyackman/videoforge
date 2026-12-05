import { describe, expect, it } from "vitest";
import { MOTION_RULES, maxConcurrentLeads } from "./motion-rules.js";
import type { RenderVisual } from "./schema.js";
import { procedureLayout, versusLayout, warningLayout } from "./scene-layout.js";
import {
  ARROW_FRAMES,
  BLINK_FRAMES,
  activeStage,
  blinkOn,
  procedureTiming,
  sceneEvents,
  sceneLeads,
  versusTiming,
  versusWinner,
  warningTiming,
} from "./scene-timing.js";
import {
  PROCEDURE_PALETTES,
  VERSUS_PALETTES,
  pickIndex,
  procedureVariant,
  seedOf,
  versusVariant,
  warningVariant,
} from "./scene-variants.js";
import { buildSfxCues } from "./sfx.js";
import { timelineSceneEvents } from "./scene-timing.js";
import { sanitizeRenderInput } from "./text.js";

type Visual<K extends string> = Extract<RenderVisual, { component: K }>;
const item = (label: string) => ({ icon: "box", label });

const versus: Visual<"versus"> = {
  component: "versus",
  left: item("新"),
  right: item("旧"),
  rows: [
    { label: "速さ", left: "速い", right: "ふつう", win: "left" },
    { label: "設定", left: "不要", right: "必要", win: "left" },
    { label: "拡張", left: "少ない", right: "豊富", win: "right" },
    { label: "価格", left: "無料", right: "無料" },
  ],
};
const procedure: Visual<"procedure"> = {
  component: "procedure",
  stages: ["a", "b", "c", "d", "e"].map(item),
};
const warning: Visual<"warning"> = {
  component: "warning",
  alerts: [{ label: "一" }, { label: "二" }, { label: "三" }, { label: "四" }],
};

const LENGTHS = [45, 60, 90, 120, 180, 240, 360, 600];
const sorted = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]!);

describe("比べる", () => {
  it("見出し → 行 → 勝ちの順に、時刻が進む。勝ち越した側の光は最後", () => {
    const t = versusTiming(versus, 240);
    const all = [
      t.header,
      ...t.rows.flatMap((r, i) => [r, t.verdicts[i]!].filter((x) => x !== undefined)),
    ];
    expect(sorted(all)).toBe(true);
    expect(t.verdicts[3]).toBeUndefined();
    expect(t.winner).toEqual({ side: "left", at: expect.any(Number) });
    expect(t.winner!.at).toBeGreaterThan(Math.max(...all));
    for (let i = 0; i < 3; i++) expect(t.verdicts[i]!).toBeGreaterThan(t.rows[i]!);
  });

  it("勝ち越しは、勝ちの数で決まる。同数や勝ちなしは決めない", () => {
    expect(versusWinner(versus)).toBe("left");
    expect(
      versusWinner({ ...versus, rows: versus.rows.map((r) => ({ ...r, win: undefined })) }),
    ).toBeUndefined();
    const tie: Visual<"versus"> = {
      ...versus,
      rows: [
        { label: "a", left: "1", right: "2", win: "left" },
        { label: "b", left: "1", right: "2", win: "right" },
      ],
    };
    expect(versusWinner(tie)).toBeUndefined();
    expect(versusTiming(tie, 240).winner).toBeUndefined();
  });

  it("イベントは 見出し・行・勝ち・勝ち越し で、勝ちの数だけ勝ちが出る", () => {
    const events = sceneEvents(versus, 240);
    const count = (kind: string) => events.filter((e) => e.kind === kind).length;
    expect([count("sideIn"), count("rowIn"), count("verdict"), count("crown")]).toEqual([
      1, 4, 3, 1,
    ]);
  });

  it("配置は、縦の画面でも横の画面でも領域に収まり、左右が重ならない", () => {
    for (const [w, h] of [
      [940, 1100],
      [940, 700],
      [1700, 800],
    ] as const) {
      for (const rows of [2, 3, 4]) {
        const L = versusLayout(w, h, rows);
        const rects = [L.head.left, L.head.right, ...L.rows.flatMap((r) => [r.left, r.right])];
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(-0.001);
          expect(r.x + r.width).toBeLessThanOrEqual(w + 0.001);
          expect(r.y).toBeGreaterThanOrEqual(-0.001);
          expect(r.y + r.height).toBeLessThanOrEqual(h + 0.001);
        }
        expect(L.head.left.x + L.head.left.width).toBeLessThan(L.head.right.x);
      }
    }
  });
});

describe("手順", () => {
  it("矢印は、次の段が強くなるのと同時に伸び終わる", () => {
    const t = procedureTiming(procedure, 240);
    expect(t.arrows).toHaveLength(4);
    t.arrows.forEach((at, i) => expect(at + ARROW_FRAMES).toBe(t.stages[i + 1]));
    expect(sorted(t.stages)).toBe(true);
  });

  it("今の段は 1 つだけ。時刻が進むと、次の段へ移る", () => {
    const t = procedureTiming(procedure, 240);
    expect(activeStage(t, 0)).toBe(-1);
    expect(activeStage(t, t.stages[0]!)).toBe(0);
    expect(activeStage(t, t.stages[2]! - 1)).toBe(1);
    expect(activeStage(t, 9999)).toBe(4);
  });

  it("最後の段だけ、終わりの音になるイベントを持つ", () => {
    const events = sceneEvents(procedure, 240);
    expect(events.filter((e) => e.kind === "stageOn")).toHaveLength(3);
    expect(events.filter((e) => e.kind === "stageDone")).toHaveLength(1);
    expect(events.filter((e) => e.kind === "arrowGo")).toHaveLength(4);
  });

  it("縦の画面は縦に、横の画面は横に並べ、どちらも領域に収まる", () => {
    for (const zigzag of [false, true]) {
      for (const count of [2, 3, 5]) {
        for (const [w, h, horizontal] of [
          [940, 1100, false],
          [1700, 800, true],
        ] as const) {
          const L = procedureLayout(w, h, count, zigzag);
          expect(L.horizontal).toBe(horizontal);
          expect(L.cards).toHaveLength(count);
          expect(L.arrows).toHaveLength(count - 1);
          for (const r of L.cards) {
            expect(r.x).toBeGreaterThanOrEqual(-0.001);
            expect(r.x + r.width).toBeLessThanOrEqual(w + 0.001);
            expect(r.y).toBeGreaterThanOrEqual(-0.001);
            expect(r.y + r.height).toBeLessThanOrEqual(h + 0.001);
          }
        }
      }
    }
  });
});

describe("警告", () => {
  it("点滅は 1 回に 1 項目: 点滅の区間は重ならず、見出しの動きとも重ならない", () => {
    for (const n of LENGTHS) {
      const t = warningTiming(warning, n);
      expect(t.blink).toBeLessThanOrEqual(BLINK_FRAMES);
      expect(t.alerts[0]!).toBeGreaterThanOrEqual(t.banner + MOTION_RULES.leadFrames);
      t.alerts.forEach((at, i) => {
        if (i > 0) expect(at - t.alerts[i - 1]!).toBeGreaterThanOrEqual(t.blink);
      });
    }
  });

  it("点滅は、点く・消える・点くを繰り返し、終わったあとは点いたまま", () => {
    const pattern = Array.from({ length: 18 }, (_, i) => blinkOn(i, 18));
    const changes = pattern.filter((on, i) => i > 0 && on !== pattern[i - 1]).length;
    expect(pattern[0]).toBe(true);
    expect(changes).toBe(4);
    expect(blinkOn(18, 18)).toBe(true);
    expect(blinkOn(-1, 18)).toBe(false);
  });

  it("配置は、領域に収まる。幅の広い領域でも、行は広がりすぎない", () => {
    for (const [w, h] of [
      [940, 1100],
      [940, 600],
      [1700, 800],
    ] as const) {
      for (const count of [1, 2, 4]) {
        const L = warningLayout(w, h, count);
        for (const r of [L.banner, ...L.rows]) {
          expect(r.x).toBeGreaterThanOrEqual(-0.001);
          expect(r.x + r.width).toBeLessThanOrEqual(w + 0.001);
          expect(r.y).toBeGreaterThanOrEqual(-0.001);
          expect(r.y + r.height).toBeLessThanOrEqual(h + 0.001);
        }
      }
    }
    expect(warningLayout(1700, 800, 2).banner.width).toBeLessThanOrEqual(980);
  });
});

describe("主役の動きの決まり", () => {
  it.each([
    ["比べる", versus],
    ["手順", procedure],
    ["警告", warning],
  ] as const)("%s: どの長さの文でも、同時に動く主役は上限以下", (_name, visual) => {
    for (const n of LENGTHS) {
      expect(maxConcurrentLeads(sceneLeads(visual, n))).toBeLessThanOrEqual(MOTION_RULES.maxLeads);
    }
  });

  it("新しい型は、カメラを動かさない (動きの表にカメラの項目がない)", () => {
    for (const visual of [versus, procedure, warning]) {
      expect(sceneLeads(visual, 240).some((l) => /カメラ|寄り/.test(l.label))).toBe(false);
    }
  });
});

describe("題材ごとの見せ方の違い", () => {
  it("同じ中身なら、何度でも同じ見た目になる", () => {
    expect(versusVariant(versus)).toEqual(versusVariant(structuredClone(versus)));
    expect(procedureVariant(procedure)).toEqual(procedureVariant(structuredClone(procedure)));
    expect(warningVariant(warning)).toEqual(warningVariant(structuredClone(warning)));
  });

  it("中身が違えば、見た目はばらける (範囲の中の、すべての選択肢が出る)", () => {
    const labels = Array.from({ length: 80 }, (_, i) => `題材${i}`);
    const palettes = new Set(
      labels.map((l) => versusVariant({ ...versus, left: item(l) }).palette),
    );
    expect(palettes.size).toBe(VERSUS_PALETTES);
    const procedures = labels.map((l) =>
      procedureVariant({ ...procedure, stages: [item(l), item("x")] }),
    );
    expect(new Set(procedures.map((v) => v.palette)).size).toBe(PROCEDURE_PALETTES);
    expect(new Set(procedures.map((v) => v.zigzag))).toEqual(new Set([true, false]));
    const warnings = labels.map((l) => warningVariant({ ...warning, alerts: [{ label: l }] }));
    expect(new Set(warnings.map((v) => v.accent))).toEqual(new Set(["red", "ember"]));
    expect(new Set(warnings.map((v) => v.frame))).toEqual(new Set(["stripes", "brackets"]));
  });

  it("選ぶ項目の名前が違えば、独立に決まる。種は範囲に収まる", () => {
    const seed = seedOf(["a", "b"]);
    expect(seed).toBeGreaterThanOrEqual(0);
    for (let salt = 0; salt < 20; salt++) expect(pickIndex(seed, salt, 3)).toBeLessThan(3);
    expect(seedOf(["ab"])).not.toBe(seedOf(["a", "b"]));
  });
});

describe("効果音の割り当て", () => {
  const cues = (visual: RenderVisual, n = 240) => {
    const timeline = {
      durationMs: 8000,
      segments: [
        {
          id: "s",
          visual,
          startMs: 0,
          durationMs: 8000,
          lines: [{ id: "l", text: "t", startMs: 0, durationMs: 8000 }],
        },
      ],
    };
    void n;
    return buildSfxCues(timelineSceneEvents(timeline), [], {
      enabled: true,
      volume: 0.25,
      duck: 0.5,
    });
  };

  it("比べる: 見出しと行は pop、勝ちは ping、勝ち越しは finale", () => {
    const sounds = new Set(cues(versus).map((c) => c.sound));
    expect(sounds).toEqual(new Set(["swish", "pop", "ping", "finale"]));
  });

  it("手順: 矢印は swish、段は pop、最後は chime", () => {
    const sounds = cues(procedure).map((c) => c.sound);
    expect(new Set(sounds)).toEqual(new Set(["swish", "pop", "chime"]));
    expect(sounds.at(-1)).toBe("chime");
  });

  it("警告: 見出しは thud、点滅ごとに glitch。点滅の数だけ鳴る", () => {
    const list = cues(warning);
    expect(list.filter((c) => c.sound === "thud")).toHaveLength(1);
    expect(list.filter((c) => c.sound === "glitch")).toHaveLength(4);
  });
});

describe("画面に出す文字", () => {
  it("新しい型の文字から、マークアップを取り除く", () => {
    const input = sanitizeRenderInput({
      schemaVersion: 1,
      theme: "auto",
      topic: { kind: "news", title: "t", facts: [] },
      landscape: {
        durationMs: 1000,
        segments: [
          {
            id: "a",
            visual: {
              component: "warning",
              alerts: [{ label: "<b>危険</b>" }],
              title: "<i>注意</i>",
            },
            startMs: 0,
            durationMs: 1000,
            lines: [{ id: "l", text: "語り", startMs: 0, durationMs: 1000 }],
          },
        ],
      },
    });
    const visual = input.landscape.segments[0]!.visual as Visual<"warning">;
    expect(visual.alerts[0]!.label).not.toMatch(/[<>]/);
    expect(visual.title).not.toMatch(/[<>]/);
  });
});
