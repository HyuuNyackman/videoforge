import { describe, expect, it } from "vitest";
import { benefitCues, beforeAfterCues, cueOf, narrationCues } from "./narration-cues.js";
import { MOTION_RULES, maxConcurrentLeads } from "./motion-rules.js";
import { benefitsLayout, beforeAfterLayout } from "./scene-layout.js";
import {
  activeBenefit,
  activeFlip,
  beforeAfterTiming,
  benefitsTiming,
  sceneEvents,
  sceneLeads,
  spreadStarts,
} from "./scene-timing.js";
import type { RenderVisual } from "./schema.js";

type V<K extends string> = Extract<RenderVisual, { component: K }>;

const rows = [
  { label: "macOS", before: "Apple VF など", after: "Docker VMM" },
  { label: "Windows", before: "WSL 2・Hyper-V", after: "Docker VMM" },
  { label: "Linux", before: "QEMU (KVM)", after: "Docker VMM" },
];
const beforeafter: V<"beforeafter"> = { component: "beforeafter", rows };
const benefits: V<"benefits"> = {
  component: "benefits",
  benefits: [
    {
      icon: "zap",
      head: "パフォーマンス",
      text: "コードの検索が速い",
      stat: { value: 7, unit: "倍" },
    },
    { icon: "shield", head: "分離性", text: "メモリを返す" },
    { icon: "check", head: "安定性", text: "動きが安定する" },
  ],
};
const LENGTHS = [60, 90, 120, 180, 300, 600, 900];

describe("語りの位置 (cues)", () => {
  const text = "macOS は Apple の基盤、Windows は WSL 2 でした。Docker VMM は、これに代わります。";

  it("言葉が語りに出る位置を、文の先頭からの割合で返す。出なければ無し", () => {
    const at = cueOf(text, ["docker vmm"]);
    expect(at).toBeGreaterThan(0.4);
    expect(at).toBeLessThan(0.7);
    expect(cueOf(text, ["存在しない言葉"])).toBeUndefined();
    expect(cueOf("", ["a"])).toBeUndefined();
  });

  it("見つからない項目は前後のあいだに置き、位置は前の項目より前にならない", () => {
    const cues = narrationCues("AAA BBB CCC", [["AAA"], ["なし"], ["CCC"]], { lo: 0, hi: 1 });
    expect(cues[0]).toBe(0);
    expect(cues[1]!).toBeGreaterThanOrEqual(cues[0]!);
    expect(cues[2]!).toBeGreaterThanOrEqual(cues[1]!);
  });

  it("前と後は後の言葉、メリットは見出しの位置から決める", () => {
    const flips = beforeAfterCues(rows, text);
    expect(new Set(flips).size).toBe(1);
    const heads = benefitCues(
      benefits.benefits,
      "まずパフォーマンス。次に分離性。最後に安定性です。",
    );
    expect(heads[0]!).toBeLessThan(heads[1]!);
    expect(heads[1]!).toBeLessThan(heads[2]!);
  });
});

describe("項目の時刻の振り分け", () => {
  it("間をあけ、範囲に収め、前の項目より前にならない", () => {
    const out = spreadStarts([10, 12, 14], 18, 5, 100);
    expect(out[0]!).toBeGreaterThanOrEqual(5);
    expect(out[1]! - out[0]!).toBeGreaterThanOrEqual(18);
    expect(out[2]! - out[1]!).toBeGreaterThanOrEqual(18);
    expect(spreadStarts([90, 95, 99], 18, 5, 100)[2]).toBeLessThanOrEqual(100);
  });
});

describe("前と後 (環境ごとの表)", () => {
  it("前の行が現れてから、行ごとに順に、間をあけて後へ切り替わる", () => {
    const t = beforeAfterTiming({ ...beforeafter, cues: [0.6, 0.6, 0.6] }, 600);
    expect(Math.min(...t.flips)).toBeGreaterThan(Math.max(...t.rows));
    t.flips.forEach((at, i) => {
      if (i > 0) expect(at - t.flips[i - 1]!).toBeGreaterThanOrEqual(12);
    });
    // 後を語る位置 (6 割) に、最初の切り替えが来る
    expect(Math.abs(t.flips[0]! - 360)).toBeLessThanOrEqual(2);
    expect(activeFlip(t, t.flips[0]! - 1)).toBe(-1);
    expect(activeFlip(t, t.flips[1]!)).toBe(1);
  });

  it("全行を同じ時刻に切り替えない。主役は 1 行ずつ (詰まる短い文でも 2 つまで)", () => {
    for (const n of LENGTHS) {
      const t = beforeAfterTiming(beforeafter, n);
      expect(new Set(t.flips).size).toBe(t.flips.length);
      const leads = sceneLeads(beforeafter, n);
      expect(maxConcurrentLeads(leads)).toBeLessThanOrEqual(MOTION_RULES.maxLeads);
      expect(leads.some((l) => /カメラ|寄り/.test(l.label))).toBe(false);
    }
    expect(maxConcurrentLeads(sceneLeads(beforeafter, 600))).toBe(1);
  });

  it("切り替えは flip の動きで、最後の行は settle", () => {
    const kinds = sceneEvents(beforeafter, 600).map((e) => e.kind);
    expect(kinds.filter((k) => k === "flip")).toHaveLength(2);
    expect(kinds).toContain("settle");
  });

  it("配置は領域に収まり、行は上から下へ並ぶ", () => {
    for (const count of [2, 3, 4]) {
      const L = beforeAfterLayout(1080, 1500, count);
      L.rows.forEach((r, i) => {
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.height).toBeLessThanOrEqual(1500);
        if (i > 0) expect(r.y).toBeGreaterThan(L.rows[i - 1]!.y);
      });
    }
  });
});

describe("メリット列挙", () => {
  it("項目が 1 つずつ順に出て、今の項目が変わる", () => {
    const t = benefitsTiming(benefits, 600);
    expect(t.items).toHaveLength(3);
    t.items.forEach((at, i) => {
      if (i > 0) expect(at).toBeGreaterThan(t.items[i - 1]!);
    });
    expect(activeBenefit(t, 0)).toBe(-1);
    expect(activeBenefit(t, t.items[1]!)).toBe(1);
    expect(activeBenefit(t, 599)).toBe(2);
  });

  it("同時の主役は 2 つ以下 (最大の 5 項目でも、短い文でも)", () => {
    const five: V<"benefits"> = {
      ...benefits,
      benefits: Array.from({ length: 5 }, (_, i) => ({ icon: "box", head: `${i}`, text: "説明" })),
    };
    for (const visual of [benefits, five]) {
      for (const n of LENGTHS) {
        expect(maxConcurrentLeads(sceneLeads(visual, n))).toBeLessThanOrEqual(2);
      }
    }
    expect(maxConcurrentLeads(sceneLeads(five, 600))).toBe(1);
  });

  it("配置は領域に収まり、カードは上から下へ並ぶ", () => {
    for (const count of [3, 4, 5]) {
      const L = benefitsLayout(1080, 1500, count);
      L.cards.forEach((c, i) => {
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.y + c.height).toBeLessThanOrEqual(1500);
        if (i > 0) expect(c.y).toBeGreaterThan(L.cards[i - 1]!.y);
      });
    }
  });
});
