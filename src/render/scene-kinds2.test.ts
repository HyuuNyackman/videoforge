import { describe, expect, it } from "vitest";
import { MOTION_RULES, maxConcurrentLeads } from "./motion-rules.js";
import type { RenderVisual } from "./schema.js";
import {
  beforeAfterLayout,
  browserLayout,
  chartLayout,
  snippetLayout,
  stackLayout,
  timelineLayout,
} from "./scene-layout.js";
import type { Rect } from "./layout.js";
import {
  activePoint,
  beforeAfterTiming,
  browserTiming,
  chartPeak,
  chartTiming,
  sceneEvents,
  sceneLeads,
  sequenceFrames,
  snippetTiming,
  stackFocus,
  stackTiming,
  timelineTiming,
} from "./scene-timing.js";
import {
  beforeAfterVariant,
  browserVariant,
  chartVariant,
  snippetVariant,
  stackVariant,
  timelineVariant,
} from "./scene-variants.js";
import { buildSfxCues } from "./sfx.js";
import { timelineSceneEvents } from "./scene-timing.js";
import { sanitizeRenderInput } from "./text.js";

type V<K extends string> = Extract<RenderVisual, { component: K }>;
const item = (label: string) => ({ icon: "box", label });

const chart: V<"chart"> = {
  component: "chart",
  bars: [
    { label: "旧", value: 120 },
    { label: "中", value: 300 },
    { label: "新", value: 480 },
  ],
  unit: "件",
  better: "high",
};
const snippet: V<"snippet"> = {
  component: "snippet",
  lang: "bash",
  lines: ["$ tool init", "$ tool run --fast", "# done"],
  marks: [1],
};
const stack: V<"stack"> = {
  component: "stack",
  layers: ["基盤", "実行", "アプリ", "画面"].map(item),
  focus: 1,
};
const timeline: V<"timeline"> = {
  component: "timeline",
  points: [
    { when: "最初", label: "試作" },
    { when: "半年後", label: "公開" },
    { when: "今", label: "新版" },
  ],
};
const beforeafter: V<"beforeafter"> = {
  component: "beforeafter",
  title: "設定",
  rows: [
    { label: "起動", before: "遅い", after: "速い" },
    { label: "画面", before: "複雑", after: "すっきり" },
    { label: "価格", before: "無料", after: "無料" },
  ],
};
const browser: V<"browser"> = {
  component: "browser",
  url: "example.app/home",
  title: "ホーム",
  tiles: ["検索", "集計", "設定", "共有"].map(item),
};

const ALL = [chart, snippet, stack, timeline, beforeafter, browser] as const;
const LENGTHS = [45, 60, 90, 120, 180, 240, 360, 600];

describe("主役の動きの決まり (第 2 弾)", () => {
  it.each(ALL.map((v) => [v.component, v] as const))(
    "%s: どの長さの文でも、同時に動く主役は上限以下。カメラは動かさない",
    (_name, visual) => {
      for (const n of LENGTHS) {
        const leads = sceneLeads(visual, n);
        expect(leads.length).toBeGreaterThan(1);
        expect(maxConcurrentLeads(leads)).toBeLessThanOrEqual(MOTION_RULES.maxLeads);
        expect(leads.some((l) => /カメラ|寄り/.test(l.label))).toBe(false);
      }
    },
  );

  it("最大の個数 (棒 5・行 6 + 要所 2・層 5・点 5・行 4・要素 6) でも守る", () => {
    const big: RenderVisual[] = [
      { ...chart, bars: Array.from({ length: 5 }, (_, i) => ({ label: `${i}`, value: i + 1 })) },
      { ...snippet, lines: ["a", "b", "c", "d", "e", "f"], marks: [0, 5] },
      { ...stack, layers: Array.from({ length: 5 }, (_, i) => item(`${i}`)) },
      {
        ...timeline,
        points: Array.from({ length: 5 }, (_, i) => ({ when: `${i}`, label: `${i}` })),
      },
      {
        ...beforeafter,
        rows: Array.from({ length: 4 }, (_, i) => ({ label: `${i}`, before: "a", after: "b" })),
      },
      { ...browser, tiles: Array.from({ length: 6 }, (_, i) => item(`${i}`)) },
    ];
    for (const visual of big) {
      for (const n of LENGTHS) {
        expect(maxConcurrentLeads(sceneLeads(visual, n))).toBeLessThanOrEqual(2);
      }
    }
  });

  it("動きの並びは、6 フレーム以上あけて、時刻の順", () => {
    const frames = sequenceFrames(240, 6);
    frames.forEach((f, i) => {
      if (i > 0) expect(f - frames[i - 1]!).toBeGreaterThanOrEqual(6);
    });
  });
});

describe("グラフ", () => {
  it("棒は順に伸び、良い方の棒の強調は最後", () => {
    const t = chartTiming(chart, 240);
    expect(t.bars).toHaveLength(3);
    expect(t.peak).toBeGreaterThan(Math.max(...t.bars));
    expect(chartPeak(chart)).toBe(2);
  });

  it("強調は良い方の棒に付く: 小さいほうが良いなら最小、向きがなければ強調しない", () => {
    expect(chartPeak({ ...chart, better: "low" })).toBe(0);
    expect(chartPeak({ ...chart, better: undefined })).toBeUndefined();
    const flat = { ...chart, bars: chart.bars.map((bar) => ({ ...bar, value: 5 })) };
    expect(chartPeak(flat)).toBeUndefined();
    const none = chartTiming({ ...chart, better: undefined }, 240);
    expect(none.peak).toBeUndefined();
    expect(none.bars).toHaveLength(3);
    const kinds = sceneEvents({ ...chart, better: undefined }, 240).map((e) => e.kind);
    expect(kinds).not.toContain("settle");
  });

  it.each([
    ["縦", "vertical"],
    ["横", "horizontal"],
  ] as const)("配置 (%s) は、棒の置き場と名前が領域に収まる", (_n, orientation) => {
    for (const [w, h] of [
      [940, 1500],
      [940, 900],
    ] as const) {
      for (const count of [2, 5]) {
        const L = chartLayout(w, h, count, orientation);
        for (const r of [...L.slots, ...L.labels]) inside(r, w, h);
      }
    }
  });
});

function inside(r: Rect, w: number, h: number): void {
  expect(r.x).toBeGreaterThanOrEqual(-0.5);
  expect(r.x + r.width).toBeLessThanOrEqual(w + 0.5);
  expect(r.y).toBeGreaterThanOrEqual(-0.5);
  expect(r.y + r.height).toBeLessThanOrEqual(h + 0.5);
}

describe("コード", () => {
  it("行は順に打ち込まれ、要所が光るのは打ち込んだあと", () => {
    const t = snippetTiming(snippet, 240);
    expect(t.lines).toHaveLength(3);
    expect(t.marks).toHaveLength(1);
    expect(t.marks[0]!).toBeGreaterThan(t.lines[2]!);
    t.lines.forEach((at, i) => {
      if (i > 0) expect(at - t.lines[i - 1]!).toBeGreaterThanOrEqual(12);
    });
  });

  it("窓は領域に収まり、長い行は字を小さくして収める", () => {
    const short = snippetLayout(940, 1500, ["a", "b"]);
    const long = snippetLayout(940, 1500, ["x".repeat(36), "y"]);
    inside(short.panel, 940, 1500);
    inside(long.panel, 940, 1500);
    expect(long.fontSize).toBeLessThan(short.fontSize);
    expect(long.fontSize).toBeGreaterThanOrEqual(26);
  });
});

describe("積み重ね", () => {
  it("層は下から順に積まれ、今の層が光るのは積み終えたあと。光る層は指定のとおり", () => {
    const t = stackTiming(stack, 240);
    expect(t.focus).toBeGreaterThan(Math.max(...t.layers));
    expect(stackFocus(stack)).toBe(1);
    expect(stackFocus({ ...stack, focus: undefined })).toBe(3);
    expect(stackFocus({ ...stack, focus: 4 })).toBe(3);
  });

  it("配置は、下の層が下に来て、領域に収まる。層の幅と高さは、どれも同じ", () => {
    for (const count of [2, 3, 5]) {
      const L = stackLayout(940, 1500, count);
      L.layers.forEach((r) => inside(r, 940, 1500));
      expect(L.layers[0]!.y).toBeGreaterThan(L.layers[count - 1]!.y);
      expect(new Set(L.layers.map((r) => r.width)).size).toBe(1);
      expect(new Set(L.layers.map((r) => r.height)).size).toBe(1);
      expect(new Set(L.layers.map((r) => r.x)).size).toBe(1);
    }
  });
});

describe("年表", () => {
  it("点は順に進み、今の点は 1 つ", () => {
    const t = timelineTiming(timeline, 240);
    expect(activePoint(t, 0)).toBe(-1);
    expect(activePoint(t, t.points[1]!)).toBe(1);
    expect(activePoint(t, 99999)).toBe(2);
  });

  it.each([false, true])("配置 (交互 %s) は領域に収まり、点は上から下へ並ぶ", (alternate) => {
    const L = timelineLayout(940, 1500, 5, alternate);
    L.texts.forEach((t) => inside(t.rect, 940, 1500));
    L.dots.forEach((d, i) => {
      if (i > 0) expect(d.y).toBeGreaterThan(L.dots[i - 1]!.y);
    });
    if (alternate) expect(new Set(L.texts.map((t) => t.align))).toEqual(new Set(["left", "right"]));
  });
});

describe("前と後", () => {
  it("前の画面を見せてから切り替わり、変わった行が順に光る", () => {
    const t = beforeAfterTiming(beforeafter, 240);
    expect(t.wipe).toBeGreaterThan(t.screen + 20);
    expect(Math.min(...t.rows)).toBeGreaterThan(t.wipe);
  });

  it("配置は領域に収まる", () => {
    for (const count of [1, 4]) {
      const L = beforeAfterLayout(940, 1500, count);
      inside(L.screen, 940, 1500);
      L.rows.forEach((r) => inside(r, 940, 1500));
    }
  });
});

describe("ブラウザの枠", () => {
  it("枠 → アドレス → 要素 → 押す の順", () => {
    const t = browserTiming(browser, 240);
    expect(t.url).toBeGreaterThan(t.frame);
    expect(t.tiles[0]!).toBeGreaterThan(t.url);
    expect(t.click).toBeGreaterThan(Math.max(...t.tiles));
  });

  it.each([true, false])("配置 (2 列 %s) は領域に収まり、要素は窓の中", (grid) => {
    for (const title of [true, false]) {
      const L = browserLayout(940, 1500, 6, grid, title);
      inside(L.window, 940, 1500);
      L.tiles.forEach((r) => {
        inside(r, 940, 1500);
        expect(r.y).toBeGreaterThanOrEqual(L.bar.y + L.bar.height);
        expect(r.y + r.height).toBeLessThanOrEqual(L.window.y + L.window.height + 0.5);
      });
    }
  });
});

describe("題材ごとの見せ方の違い (配置と動きの向きだけ。色は変えない)", () => {
  it("同じ中身なら同じ見た目", () => {
    expect(chartVariant(chart)).toEqual(chartVariant(structuredClone(chart)));
    expect(browserVariant(browser)).toEqual(browserVariant(structuredClone(browser)));
  });

  it("中身が違えば、どちらの選択肢も出る", () => {
    const labels = Array.from({ length: 80 }, (_, i) => `題材${i}`);
    const seen = <T>(f: (l: string) => T) => new Set(labels.map(f));
    expect(seen((l) => chartVariant({ ...chart, unit: l }).orientation)).toEqual(
      new Set(["vertical", "horizontal"]),
    );
    expect(seen((l) => snippetVariant({ ...snippet, lines: [l] }).cursor)).toEqual(
      new Set(["block", "bar"]),
    );
    expect(seen((l) => stackVariant({ ...stack, layers: [item(l), item("x")] }).entry)).toEqual(
      new Set(["drop", "slide"]),
    );
    expect(
      seen(
        (l) =>
          timelineVariant({
            ...timeline,
            points: [
              { when: "a", label: l },
              { when: "b", label: "x" },
            ],
          }).side,
      ),
    ).toEqual(new Set(["right", "alternate"]));
    expect(
      seen(
        (l) =>
          beforeAfterVariant({ ...beforeafter, rows: [{ label: l, before: "a", after: "b" }] })
            .wipe,
      ),
    ).toEqual(new Set(["down", "across"]));
    expect(seen((l) => browserVariant({ ...browser, url: l }).layout)).toEqual(
      new Set(["grid", "list"]),
    );
  });
});

describe("効果音の割り当て", () => {
  const cues = (visual: RenderVisual) =>
    buildSfxCues(
      timelineSceneEvents({
        durationMs: 9000,
        segments: [
          {
            id: "s",
            visual,
            startMs: 0,
            durationMs: 9000,
            lines: [{ id: "l", text: "t", startMs: 0, durationMs: 9000 }],
          },
        ],
      }),
      [],
      { enabled: true, volume: 0.25, duck: 0.5 },
    ).map((c) => c.sound);

  it("グラフ・積み重ね・年表は、現れるのが pop、山場が chime", () => {
    for (const visual of [chart, stack, timeline]) {
      const sounds = cues(visual);
      expect(sounds).toContain("pop");
      expect(sounds.at(-1)).toBe("chime");
    }
  });

  it("コードは、打ち込みが tick、要所が ping", () => {
    const sounds = new Set(cues(snippet));
    expect(sounds).toEqual(new Set(["swish", "tick", "ping"]));
  });

  it("前と後は、切り替えが swish、ブラウザの枠は、アドレスが tick で押されるのが ping", () => {
    expect(cues(beforeafter)).toContain("chime");
    const b = new Set(cues(browser));
    expect(b.has("tick") && b.has("ping") && b.has("pop")).toBe(true);
    expect(sceneEvents(beforeafter, 240).some((e) => e.kind === "flip")).toBe(true);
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
              ...browser,
              url: "<b>example.app</b>",
              tiles: [{ icon: "box", label: "<i>検索</i>" }, item("b")],
            },
            startMs: 0,
            durationMs: 1000,
            lines: [{ id: "l", text: "語り", startMs: 0, durationMs: 1000 }],
          },
        ],
      },
    });
    const v = input.landscape.segments[0]!.visual as V<"browser">;
    expect(v.url).not.toMatch(/[<>]/);
    expect(v.tiles[0]!.label).not.toMatch(/[<>]/);
  });
});
