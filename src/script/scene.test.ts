import { describe, expect, it } from "vitest";
import { Script, scriptJsonSchema } from "../core/script-schema.js";
import { toLlmJsonSchema } from "../llm/index.js";
import { ICON_NAMES } from "../render/icon-names.js";
import { fixtureScript } from "./fixture.js";
import { normalizeScenes, sceneGuide, withScenes } from "./scene.js";

/** 台本の JSON に、Shorts の場面を足したもの */
function withScenesRaw(scenes: unknown): Record<string, unknown> {
  const script = fixtureScript("sample");
  return { ...script, shorts: { ...script.shorts, scenes } } as unknown as Record<string, unknown>;
}

const scenesOf = (value: unknown): Record<string, unknown>[] =>
  ((value as { shorts: { scenes: Record<string, unknown>[] } }).shorts.scenes ?? []) as Record<
    string,
    unknown
  >[];

describe("normalizeScenes", () => {
  it("決まりを満たす場面は、そのまま通り、台本の検証も通る", () => {
    const raw = withScenesRaw([
      {
        lineId: "sh-hook",
        component: "hook",
        removed: [{ icon: "server", label: "設備" }],
        lit: [{ icon: "laptop", label: "PC" }],
        title: "名前",
        caption: "動作確認の台本を短くお見せします",
        highlights: ["台本"],
      },
      { lineId: "sh-outro", component: "outro", question: "あなたは?" },
    ]);
    const { value, warnings } = normalizeScenes(raw);
    expect(Script.safeParse(value).success).toBe(true);
    expect(scenesOf(value)[0]).toMatchObject({ component: "hook", title: "名前" });
    expect(warnings.some((w) => w.includes("決まりを満たさない"))).toBe(false);
  });

  it("上限を超えたラベル・個数は収め、一覧にないアイコンは予備のアイコンにする", () => {
    const raw = withScenesRaw([
      {
        lineId: "sh-hook",
        component: "hook",
        removed: [],
        lit: Array.from({ length: 9 }, () => ({ icon: "rocket", label: "あ".repeat(30) })),
      },
    ]);
    const scene = scenesOf(normalizeScenes(raw).value)[0]!;
    const lit = scene["lit"] as { icon: string; label: string }[];
    expect(lit).toHaveLength(4);
    expect(lit[0]).toEqual({ icon: "box", label: "あ".repeat(10) });
  });

  it("範囲外・自分自身への流れは外し、節点が足りなければ要点にする", () => {
    const nodes = [
      { icon: "server", label: "中央" },
      { icon: "laptop", label: "a" },
    ];
    const ok = scenesOf(
      normalizeScenes(
        withScenesRaw([
          {
            lineId: "sh-hook",
            component: "network",
            nodes,
            flows: [
              { from: 0, to: 1, kind: "data" },
              { from: 0, to: 5 },
              { from: 1, to: 1 },
              { from: 1, to: 0, kind: "weird" },
            ],
          },
        ]),
      ).value,
    )[0]!;
    expect(ok["flows"]).toEqual([
      { from: 0, to: 1, kind: "data" },
      { from: 1, to: 0 },
    ]);

    const broken = normalizeScenes(
      withScenesRaw([{ lineId: "sh-hook", component: "network", nodes: [nodes[0]], flows: [] }]),
    );
    expect(scenesOf(broken.value)[0]).toMatchObject({ component: "points" });
    expect(broken.warnings.some((w) => w.includes("要点に替えました"))).toBe(true);
    expect(Script.safeParse(broken.value).success).toBe(true);
  });

  it("知らない型・数でない値・lineId のない場面は、要点にするか外す", () => {
    const { value, warnings } = normalizeScenes(
      withScenesRaw([
        { lineId: "sh-hook", component: "wobble" },
        { lineId: "sh-outro", component: "counter", value: "たくさん", unit: "", chips: [] },
        { component: "outro", question: "?" },
        { lineId: "no-such-line", component: "outro", question: "?" },
        { lineId: "sh-hook", component: "outro", question: "重複" },
      ]),
    );
    expect(scenesOf(value).map((s) => [s["lineId"], s["component"]])).toEqual([
      ["sh-hook", "points"],
      ["sh-outro", "points"],
    ]);
    expect(warnings.filter((w) => w.includes("要点に替えました"))).toHaveLength(2);
    expect(warnings.some((w) => w.includes("lineId がない"))).toBe(true);
    expect(warnings.some((w) => w.includes("Shorts のセリフにない"))).toBe(true);
    expect(warnings.some((w) => w.includes("重なっている"))).toBe(true);
    expect(Script.safeParse(value).success).toBe(true);
  });

  it("テロップがない・長すぎる・語りにない語が多いときは、語りの文から作る", () => {
    const raw = withScenesRaw([
      { lineId: "sh-hook", component: "outro", question: "?", caption: "量子コンピュータで高速化" },
      { lineId: "sh-outro", component: "outro", question: "?", caption: "あ".repeat(40) },
    ]);
    const { value, warnings } = normalizeScenes(raw);
    for (const scene of scenesOf(value)) {
      expect(typeof scene["caption"]).toBe("string");
      expect(String(scene["caption"])).not.toMatch(/[、。]/u);
    }
    expect(scenesOf(value)[0]!["caption"]).toBe("動作確認の台本を\n短くお見せします");
    expect(warnings.filter((w) => w.includes("テロップ"))).toHaveLength(2);
  });

  it("光らせる語は、テロップにあるものを 2 つまで残す", () => {
    const { value } = normalizeScenes(
      withScenesRaw([
        {
          lineId: "sh-outro",
          component: "outro",
          question: "?",
          caption: "くわしくは\n本編でどうぞ",
          highlights: ["本編", "ない", "くわしく", "どうぞ"],
        },
      ]),
    );
    expect(scenesOf(value)[0]!["highlights"]).toEqual(["本編", "くわしく"]);
  });

  it("scenes がない台本・配列でない scenes は、検証を落とさない", () => {
    const script = fixtureScript("sample");
    expect(normalizeScenes(script).value).toEqual(script);
    const bad = normalizeScenes(withScenesRaw("nope"));
    expect(Script.safeParse(bad.value).success).toBe(true);
    expect(bad.warnings).toHaveLength(1);
  });
});

describe("構造化出力のスキーマ", () => {
  const schema = withScenes(toLlmJsonSchema(scriptJsonSchema())) as {
    properties: { shorts: { required: string[]; properties: { scenes: Record<string, unknown> } } };
  };

  it("shorts.scenes は、型ごとの項目をまとめた 1 つのオブジェクトの配列 (anyOf と長い enum を使わない)", () => {
    const scenes = schema.properties.shorts.properties.scenes;
    expect(schema.properties.shorts.required).toContain("scenes");
    expect(JSON.stringify(scenes)).not.toContain("anyOf");
    const item = scenes["items"] as {
      properties: Record<string, { enum?: string[] }>;
      required: string[];
    };
    expect(item.required).toEqual(["lineId", "component"]);
    expect(item.properties["component"]!.enum).toEqual([
      "hook",
      "network",
      "counter",
      "outro",
      "points",
    ]);
    expect(
      Math.max(
        ...[...JSON.stringify(scenes).matchAll(/"enum":\[([^\]]*)\]/g)].map(
          (m) => m[1]!.split(",").length,
        ),
      ),
    ).toBeLessThanOrEqual(8);
  });

  it("入れ子は、場面 → 節点・流れ・要素の 2 段まで", () => {
    const item = (
      schema.properties.shorts.properties.scenes["items"] as {
        properties: Record<string, { items?: { items?: unknown } }>;
      }
    ).properties;
    for (const value of Object.values(item)) expect(value.items?.items).toBeUndefined();
  });
});

describe("プロンプトの場面の説明", () => {
  it("アイコンの一覧・型ごとの例・テロップの決まりと例を含む", () => {
    const guide = sceneGuide(24);
    for (const name of ICON_NAMES) expect(guide).toContain(name);
    for (const type of ["hook", "network", "counter", "outro", "points"]) {
      expect(guide).toContain(`\`${type}\``);
    }
    expect(guide).toContain("合計で 24 字まで");
    expect(guide).toContain("外れ値は捨てる");
    expect(guide.match(/例 \d: 語り/g)).toHaveLength(3);
  });
});
