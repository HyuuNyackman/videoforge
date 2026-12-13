import { describe, expect, it } from "vitest";
import { Script } from "../core/script-schema.js";
import { checkCopy } from "./check.js";
import { chartProblem } from "./counter-check.js";
import { fixtureScript } from "./fixture.js";
import { normalizeScenes, sceneGuide, withScenes } from "./scene.js";
import { topic } from "./testing.js";

const CAPTION = "動作確認の台本を短くお見せします";

/** Shorts の始めの一言を `hookText` にして、その文の場面を `scene` にした台本 */
function raw(
  scene: Record<string, unknown>,
  hookText = "これは動作確認です。",
): Record<string, unknown> {
  const script = fixtureScript("sample");
  return {
    ...script,
    shorts: {
      ...script.shorts,
      hook: { ...script.shorts.hook, text: hookText },
      scenes: [{ lineId: script.shorts.hook.id, caption: CAPTION, ...scene }],
    },
  } as unknown as Record<string, unknown>;
}

const first = (value: unknown) =>
  (value as { shorts: { scenes: Record<string, unknown>[] } }).shorts.scenes[0]!;

describe("normalizeScenes: 第 2 弾の型", () => {
  const cases: [string, Record<string, unknown>, string?][] = [
    [
      "chart",
      {
        component: "chart",
        bars: [
          { label: "旧", value: 120 },
          { label: "新", value: 480 },
        ],
        unit: "件",
      },
      "旧版は 120 件、新版は 480 件です。",
    ],
    [
      "snippet",
      { component: "snippet", lang: "bash", lines: ["$ tool init", "$ tool run"], marks: [1] },
    ],
    [
      "stack",
      {
        component: "stack",
        layers: [
          { icon: "server", label: "基盤" },
          { icon: "code", label: "アプリ" },
        ],
        focus: 1,
      },
    ],
    [
      "timeline",
      {
        component: "timeline",
        points: [
          { when: "最初", label: "試作" },
          { when: "今", label: "新版" },
        ],
      },
    ],
    [
      "beforeafter",
      {
        component: "beforeafter",
        title: "設定",
        rows: [
          { label: "起動", before: "遅い", after: "速い" },
          { label: "画面", before: "複雑", after: "すっきり" },
        ],
      },
    ],
    [
      "browser",
      {
        component: "browser",
        url: "example.app",
        tiles: [
          { icon: "search", label: "検索" },
          { icon: "chart", label: "集計" },
        ],
      },
    ],
  ];

  it.each(cases)(
    "%s: 決まりを満たせば、そのまま通り、台本の検証も通る",
    (type, scene, hookText) => {
      const { value, warnings } = normalizeScenes(raw(scene, hookText));
      expect(first(value)["component"]).toBe(type);
      expect(warnings.some((w) => w.includes("要点に替えました"))).toBe(false);
      expect(Script.safeParse(value).success).toBe(true);
    },
  );

  it("個数・字数の上限に収め、一覧にないアイコンは予備にし、範囲外の番号は外す", () => {
    const snippet = first(
      normalizeScenes(
        raw({
          component: "snippet",
          lines: Array.from({ length: 9 }, (_, i) => `行${i}`.padEnd(50, "x")),
          marks: [0, 0, 7, 2, 1],
        }),
      ).value,
    );
    expect((snippet["lines"] as string[]).length).toBe(6);
    expect([...(snippet["lines"] as string[])[0]!].length).toBe(36);
    expect(snippet["marks"]).toEqual([0, 2]);
    const browser = first(
      normalizeScenes(
        raw({
          component: "browser",
          url: "a".repeat(40),
          tiles: Array.from({ length: 9 }, () => ({
            icon: "???",
            label: "とても長いラベルの名前です",
          })),
        }),
      ).value,
    );
    expect([...(browser["url"] as string)]).toHaveLength(24);
    expect(browser["tiles"] as { icon: string; label: string }[]).toHaveLength(6);
    expect((browser["tiles"] as { icon: string }[])[0]!.icon).toBe("box");
  });

  it("崩れたデータは、要点に落とす", () => {
    for (const bad of [
      { component: "chart", bars: [{ label: "a", value: 1 }], unit: "" },
      { component: "snippet", lines: [] },
      { component: "stack", layers: [{ icon: "box", label: "1 つだけ" }] },
      { component: "timeline", points: [{ when: "今", label: "1 つだけ" }] },
      { component: "beforeafter", rows: [] },
      { component: "browser", url: "", tiles: [] },
    ]) {
      const { value, warnings } = normalizeScenes(raw(bad));
      expect(first(value)["component"]).toBe("points");
      expect(warnings.join()).toContain("要点に替えました");
    }
  });

  it("グラフの数が語りと合わないときは、要点に落とす", () => {
    const scene = {
      component: "chart",
      bars: [
        { label: "旧", value: 120 },
        { label: "新", value: 999 },
      ],
      unit: "件",
    };
    const { value, warnings } = normalizeScenes(raw(scene, "旧版は 120 件、新版は 480 件です。"));
    expect(first(value)["component"]).toBe("points");
    expect(warnings.join()).toContain("グラフ");
  });
});

describe("chartProblem", () => {
  const bars = (a: number, b: number) => [
    { label: "旧", value: a },
    { label: "新", value: b },
  ];
  it("語りの数と合えば通る。億・万の単位の倍率も許す", () => {
    expect(
      chartProblem({ bars: bars(120, 480), unit: "件" }, "120 件から 480 件へ"),
    ).toBeUndefined();
    expect(chartProblem({ bars: bars(3, 8), unit: "億" }, "3 億から 8 億へ")).toBeUndefined();
  });
  it("語りにない数・年・日付・全部同じ値は通らない", () => {
    expect(chartProblem({ bars: bars(120, 500), unit: "件" }, "120 件から 480 件へ")).toContain(
      "一致しません",
    );
    expect(chartProblem({ bars: bars(2023, 2024), unit: "" }, "2023年と2024年")).toContain("年");
    expect(chartProblem({ bars: bars(20240101, 5), unit: "" }, "20240101 と 5")).toContain("日付");
    expect(chartProblem({ bars: bars(5, 5), unit: "" }, "5 と 5")).toContain("同じ");
  });
});

describe("コードの写しの検査", () => {
  const source = "インストールは npm install --save-dev example-tool で行います。";
  const withSnippet = (lines: string[]) => {
    const script = fixtureScript(topic.key);
    return {
      ...script,
      shorts: {
        ...script.shorts,
        scenes: [{ component: "snippet" as const, lineIds: [script.shorts.hook.id], lines }],
      },
    };
  };
  it("元の本文と同じ長い行は、写しとして見つける。短い自作の例は通る", () => {
    const copied = checkCopy(withSnippet(["npm install --save-dev example-tool"]), source);
    expect(copied.problems.some((p) => p.code === "copy-run" && p.message.includes("コード"))).toBe(
      true,
    );
    expect(
      checkCopy(withSnippet(["$ tool init", "$ tool run"]), source).problems.some((p) =>
        p.message.includes("コード"),
      ),
    ).toBe(false);
  });
});

describe("プロンプトと構造化出力 (第 2 弾)", () => {
  it("型ごとの説明と例があり、題材に合うときだけ使うよう伝える", () => {
    const guide = sceneGuide();
    for (const key of ["`bars`", "`lines`", "`layers`", "`points`", "`tiles`", "`beforeafter`"]) {
      expect(guide).toContain(key);
    }
    expect(guide).toContain("題材に合う文にだけ使う。毎回使わない");
    expect(guide).toContain("記事のコードを写さず");
  });

  it("構造化出力のスキーマに、型の項目がある (anyOf を使わず、component は文字列)", () => {
    const schema = withScenes({
      type: "object",
      properties: { shorts: { type: "object", properties: {}, required: [] } },
      required: [],
    });
    const text = JSON.stringify(schema);
    expect(text).not.toContain("anyOf");
    for (const key of ["bars", "lines", "layers", "points", "tiles", "url", "before", "after"])
      expect(text).toContain(`"${key}"`);
  });
});
