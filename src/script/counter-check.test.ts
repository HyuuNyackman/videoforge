import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { counterProblem, numbersInNarration } from "./counter-check.js";
import { fixtureScript } from "./fixture.js";
import { normalizeScenes } from "./scene.js";

describe("numbersInNarration", () => {
  it("億・万・千の表記、カンマ、約、小数、% をふつうの数にする", () => {
    expect(numbersInNarration("約 6 億 5,800 万のパラメータ")).toContain(658_000_000);
    expect(numbersInNarration("6億5800万")).toContain(658_000_000);
    expect(numbersInNarration("3千5百人")).toContain(3500);
    expect(numbersInNarration("1.5万件")).toContain(15_000);
    expect(numbersInNarration("658,000,000")).toContain(658_000_000);
    expect(numbersInNarration("消費電力が 40% 下がる")).toContain(40);
    expect(numbersInNarration("１２倍")).toContain(12);
  });

  it("日付・年・版の番号は、数に入れない", () => {
    const n = numbersInNarration("2026年5月8日に v1.2.3 を出しました。2025年の話です。");
    expect(n).toEqual([]);
  });
});

describe("counterProblem", () => {
  const narration = "モデルのパラメータは、約 6 億 5,800 万にのぼります。";
  const ok = { unit: "パラメータ", chips: [] as string[] };

  it("語りの数と合えば、問題なし (約・カンマ・億万の表記を吸収)", () => {
    expect(counterProblem({ value: 658_000_000, ...ok }, narration)).toBeUndefined();
    expect(
      counterProblem({ value: 12, unit: "倍", chips: [] }, "検索が 12 倍速くなりました"),
    ).toBeUndefined();
    expect(
      counterProblem({ value: 40, unit: "%", chips: [] }, "消費電力は 40 パーセント下がる"),
    ).toBeUndefined();
    expect(
      counterProblem({ value: 658, unit: "億パラメータ", chips: [] }, "658億のパラメータ"),
    ).toBeUndefined();
  });

  it("語りに出ない数は問題", () => {
    expect(counterProblem({ value: 700_000_000, ...ok }, narration)).toContain("一致しません");
  });

  it("日付・年・版は問題", () => {
    const text = "2026 年 5 月 8 日に相次ぐ乗っ取り事件が起きました";
    expect(counterProblem({ value: 20260508, unit: "", chips: ["a"] }, text)).toContain("日付");
    expect(counterProblem({ value: 2026, unit: "年", chips: [] }, text)).toContain("年");
    expect(counterProblem({ value: 2026, unit: "", chips: ["a"] }, "2026 年の話")).toContain("年");
    expect(counterProblem({ value: 1.2, unit: "版", chips: [] }, "v1.2.3 を出しました")).toContain(
      "一致しません",
    );
  });

  it("単位もチップもなければ問題", () => {
    expect(counterProblem({ value: 12, unit: "", chips: [] }, "12 倍")).toContain(
      "意味が伝わりません",
    );
    expect(counterProblem({ value: 12, unit: "", chips: ["速い"] }, "12 倍")).toBeUndefined();
  });
});

describe("normalizeScenes: 数字の場面の検査", () => {
  const script = fixtureScript("sample");
  const withCounter = (counter: Record<string, unknown>, text?: string) => {
    const raw = structuredClone(script) as unknown as {
      shorts: { hook: { text: string }; scenes: unknown[] };
    };
    if (text !== undefined) raw.shorts.hook.text = text;
    raw.shorts.scenes = [{ lineId: "sh-hook", component: "counter", ...counter }];
    return raw;
  };

  it("本番の例: 日付が数になった場面は、points に替え、警告する", () => {
    const { value, warnings } = normalizeScenes(
      withCounter(
        { value: 20260508, unit: "", chips: [], caption: "相次ぐ乗っ取り事件" },
        "5 月 8 日に、乗っ取り事件が相次ぎました。",
      ),
    );
    const scenes = (value as { shorts: { scenes: { component: string }[] } }).shorts.scenes;
    expect(scenes[0]!.component).toBe("points");
    expect(warnings.some((w) => w.includes("shorts.scenes.0") && w.includes("日付"))).toBe(true);
    expect(Script.safeParse(value).success).toBe(true);
  });

  it("語りと合う数字の場面は、そのまま通る", () => {
    const { value, warnings } = normalizeScenes(
      withCounter(
        { value: 658_000_000, unit: "パラメータ", chips: [] },
        "パラメータは約 6 億 5,800 万です。",
      ),
    );
    const scenes = (value as { shorts: { scenes: { component: string }[] } }).shorts.scenes;
    expect(scenes[0]!.component).toBe("counter");
    expect(warnings.some((w) => w.includes("数字の場面"))).toBe(false);
  });

  it("語りと合わない数字の場面は、points に替える", () => {
    const { value, warnings } = normalizeScenes(
      withCounter({ value: 999, unit: "件", chips: [] }, "事件は 12 件ありました。"),
    );
    const scenes = (value as { shorts: { scenes: { component: string }[] } }).shorts.scenes;
    expect(scenes[0]!.component).toBe("points");
    expect(warnings.some((w) => w.includes("一致しません"))).toBe(true);
  });
});
