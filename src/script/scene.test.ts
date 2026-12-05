import { describe, expect, it } from "vitest";
import { Script, scriptJsonSchema } from "../core/script-schema.js";
import { toLlmJsonSchema } from "../llm/index.js";
import { ICON_NAMES } from "../render/icon-names.js";
import { fixtureScript } from "./fixture.js";
import { SCENE_TYPES } from "../render/scene.js";
import { SCENE_NOTE, normalizeScenes, sceneGuide, withScenes } from "./scene.js";

/** 台本の JSON に、Shorts の場面を足したもの */
function withScenesRaw(scenes: unknown): Record<string, unknown> {
  const script = fixtureScript("sample");
  return { ...script, shorts: { ...script.shorts, scenes } } as unknown as Record<string, unknown>;
}

/** 場面の、文ごとのテロップ (`captions`) */
const captionsOf = (
  scene: Record<string, unknown> | undefined,
): { caption: string; highlights?: string[] }[] =>
  (scene?.["captions"] ?? []) as { caption: string; highlights?: string[] }[];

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
        lit: Array.from({ length: 9 }, () => ({ icon: "no-such-icon", label: "あ".repeat(30) })),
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
    expect(scenesOf(value).map((s) => [s["lineIds"], s["component"]])).toEqual([
      [["sh-hook"], "points"],
      [["sh-outro"], "points"],
    ]);
    expect(warnings.filter((w) => w.includes("要点に替えました"))).toHaveLength(2);
    expect(warnings.some((w) => w.includes("lineIds がない"))).toBe(true);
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
      expect(typeof captionsOf(scene)[0]!.caption).toBe("string");
      expect(captionsOf(scene)[0]!.caption).not.toMatch(/[、。]/u);
    }
    expect(captionsOf(scenesOf(value)[0])[0]!.caption).toBe("動作確認の台本を\n短くお見せします");
    expect(warnings.filter((w) => w.includes("テロップ"))).toHaveLength(2);
  });

  it("光らせる語は、テロップにあるものを 2 つまで残す", () => {
    const { value } = normalizeScenes(
      withScenesRaw([
        {
          lineId: "sh-outro",
          component: "outro",
          question: "?",
          caption: "動作確認の台本は\nここまでです",
          highlights: ["動作確認", "ない", "ここまで", "です"],
        },
      ]),
    );
    expect(captionsOf(scenesOf(value)[0])[0]!.highlights).toEqual(["動作確認", "ここまで"]);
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
    expect(item.required).toEqual(["lineIds", "component"]);
    // 型の数が多いので、`component` は `enum` にせず文字列にする。使える型はプロンプトで伝える
    expect(item.properties["component"]).toEqual({ type: "string" });
    for (const type of SCENE_TYPES) expect(SCENE_NOTE).toContain(type);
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
    for (const type of [
      "hook",
      "network",
      "counter",
      "outro",
      "versus",
      "procedure",
      "warning",
      "points",
    ]) {
      expect(guide).toContain(`\`${type}\``);
    }
    expect(guide).toContain("合計で 24 字まで");
    expect(guide).toContain("外れ値は捨てる");
    expect(guide.match(/例 \d: 語り/g)).toHaveLength(3);
  });

  it("新しい型は、題材に合うときだけ使い、毎回は使わないよう伝える", () => {
    const guide = sceneGuide();
    expect(guide).toContain("題材に合う文にだけ使う。毎回使わない");
    expect(guide).toContain("新旧や他のツールとの違いを語る文は `versus`");
    // 型ごとのデータの説明と例
    for (const key of ["`rows`", "`stages`", "`alerts`"]) expect(guide).toContain(key);
    expect(guide).toContain('{"component":"warning"');
  });
});

describe("normalizeScenes: 比べる・手順・警告", () => {
  const caption = "動作確認の台本を短くお見せします";
  const lineIds = ["sh-hook", "sh-outro"];
  // 警告の場面は、語りにリスクの語があるときだけ使える。この節の確認は、語りにその語を入れて行う
  const RISKY = "この更新にはリスクがあるので、動作を確かめましょう。";
  const run = (scene: Record<string, unknown>, narration = RISKY) => {
    const raw = withScenesRaw([{ lineId: lineIds[0], caption, ...scene }]);
    const shorts = (raw as { shorts: { hook: { text: string } } }).shorts;
    shorts.hook = { ...shorts.hook, text: narration };
    const { value, warnings } = normalizeScenes(raw);
    return { scene: scenesOf(value)[0]!, warnings, value };
  };

  it("決まりを満たす 3 つの型は、そのまま通り、台本の検証も通る", () => {
    const cases: Record<string, unknown>[] = [
      {
        component: "versus",
        left: { icon: "terminal", label: "新" },
        right: { icon: "terminal", label: "旧" },
        rows: [
          { label: "速さ", left: "速い", right: "ふつう", win: "left" },
          { label: "設定", left: "不要", right: "必要" },
        ],
      },
      {
        component: "procedure",
        stages: [
          { icon: "download", label: "入れる" },
          { icon: "terminal", label: "動かす" },
        ],
      },
      { component: "warning", alerts: [{ icon: "key", label: "鍵を公開しない" }], title: "危険" },
    ];
    for (const input of cases) {
      const { scene, warnings, value } = run(input);
      expect(scene["component"]).toBe(input["component"]);
      expect(warnings.some((w) => w.includes("要点に替えました"))).toBe(false);
      expect(Script.safeParse(value).success).toBe(true);
    }
  });

  it("字数と個数の上限に収め、勝ちの値は左右だけ、アイコンは一覧の名前にする", () => {
    const { scene } = run({
      component: "versus",
      left: { icon: "unknown", label: "とても長い名前の新しいもの" },
      right: { icon: "server", label: "旧" },
      rows: Array.from({ length: 6 }, (_, i) => ({
        label: `項目${i}とても長い名前`,
        left: "あ".repeat(14),
        right: "い",
        win: i === 0 ? "both" : "right",
      })),
    });
    const rows = scene["rows"] as { label: string; left: string; win?: string }[];
    expect(rows).toHaveLength(4);
    expect(rows[0]!.label).toHaveLength(8);
    expect(rows[0]!.left).toHaveLength(10);
    expect(rows[0]!.win).toBeUndefined();
    expect(rows[1]!.win).toBe("right");
    expect((scene["left"] as { icon: string }).icon).toBe("box");
  });

  it("警告の項目は 4 つまで、段は 5 つまでにし、空のものは外す", () => {
    const warning = run({
      component: "warning",
      alerts: [1, 2, 3, 4, 5, 6].map((i) => ({ label: `注意${i}` })).concat([{ label: "" }]),
    });
    expect(scenesOf(warning.value)[0]!["alerts"]).toHaveLength(4);
    const procedure = run({
      component: "procedure",
      stages: Array.from({ length: 8 }, (_, i) => ({ icon: "box", label: `段${i}` })),
    });
    expect(procedure.scene["stages"]).toHaveLength(5);
  });

  it("警告は、語りにリスクの語があるときだけ。1 本に 1 回まで", () => {
    const warning = { component: "warning", alerts: [{ label: "鍵を公開しない" }] };
    expect(run(warning).scene["component"]).toBe("warning");
    const plain = run(warning, "気をつけて使いましょう。");
    expect(plain.scene["component"]).toBe("points");
    expect(plain.warnings.join()).toContain("リスク");
    // 2 つめ以降は、リスクの語があっても要点に替える
    const two = withScenesRaw([
      { lineId: "sh-hook", caption, ...warning },
      { lineId: "sh-outro", caption, ...warning },
    ]) as { shorts: { hook: { text: string }; outro: { text: string } } };
    two.shorts.hook.text = RISKY;
    two.shorts.outro.text = "脆弱性にも備えましょう。";
    const out = scenesOf(normalizeScenes(two).value);
    expect(out.map((x) => x["component"])).toEqual(["warning", "points"]);
  });

  it("崩れたデータは、要点に落とす", () => {
    for (const bad of [
      { component: "versus", left: { icon: "x", label: "新" }, rows: [] },
      { component: "versus", rows: [{ label: "a", left: "b", right: "c" }] },
      { component: "procedure", stages: [{ icon: "box", label: "1 つだけ" }] },
      { component: "warning", alerts: [] },
      { component: "warning", alerts: "注意" },
    ]) {
      const { scene, warnings } = run(bad);
      expect(scene["component"]).toBe("points");
      expect(warnings.join()).toContain("要点に替えました");
    }
  });
});

describe("normalizeScenes: 仕組み (mechanism)", () => {
  const actors = [
    { id: "srv", icon: "server", label: "サーバー", group: 0 },
    { id: "pc1", icon: "laptop", label: "PC1", group: 1 },
    { id: "pc2", icon: "no-such-icon", label: "とても長いラベルの名前", group: 1 },
  ];
  const steps = [
    {
      verb: "broadcast",
      from: "srv",
      targets: "pc1, pc2",
      item: "モデルのかたまり",
      lineId: "s3-l1",
    },
    { verb: "gather", targets: ["pc1", "pc2"], to: "srv", item: "差分", lineId: "s4-l1" },
  ];
  const caption = { caption: "動作確認の台本" };

  it("決まりを満たす図は通り、台本の検証も通る。続きの文は actors を空にできる", () => {
    const raw = withScenesRaw([
      { component: "mechanism", lineId: "s3-l1", actors, steps, ...caption },
      { component: "mechanism", lineId: "s4-l1", actors: [], steps: [], ...caption },
    ]);
    const { value, warnings } = normalizeScenes(raw);
    expect(warnings.filter((w) => w.includes("仕組み"))).toEqual([]);
    expect(Script.safeParse(value).success).toBe(true);
    const [head, rest] = scenesOf(value) as [Record<string, unknown>, Record<string, unknown>];
    const fixed = head["actors"] as { icon: string; label: string }[];
    // 一覧にないアイコンは予備に、長いラベルは 8 字に収める
    expect(fixed[2]).toMatchObject({ icon: "box", label: "とても長いラベル" });
    expect(head["steps"]).toEqual([
      expect.objectContaining({ targets: ["pc1", "pc2"], item: "モデルのかたま".slice(0, 6) }),
      expect.objectContaining({ targets: ["pc1", "pc2"], to: "srv" }),
    ]);
    expect(rest).toMatchObject({ component: "mechanism", actors: [], steps: [] });
  });

  it("手順の lineId が無ければ、その場面の文になる", () => {
    const raw = withScenesRaw([
      {
        component: "mechanism",
        lineId: "s3-l1",
        actors,
        steps: [{ verb: "send", from: "srv", to: "pc1" }],
        ...caption,
      },
    ]);
    const head = scenesOf(normalizeScenes(raw).value)[0]!;
    expect((head["steps"] as { lineId: string }[])[0]!.lineId).toBe("s3-l1");
  });

  it("actors にない id・空の手順・上限超えは、つながり (作れなければ要点) に落とし、台本全体は通る", () => {
    const unknownId = withScenesRaw([
      {
        component: "mechanism",
        lineId: "s3-l1",
        actors,
        steps: [
          { verb: "send", from: "srv", to: "pc1", item: "データ", lineId: "s3-l1" },
          { verb: "send", from: "srv", to: "ghost", lineId: "s3-l1" },
        ],
        ...caption,
      },
    ]);
    const a = normalizeScenes(unknownId);
    expect(scenesOf(a.value)[0]).toMatchObject({ component: "network" });
    expect(typeof captionsOf(scenesOf(a.value)[0])[0]!.caption).toBe("string");
    expect(scenesOf(a.value)[0]!["flows"]).toEqual([
      { from: 0, to: 1, label: "データ", kind: "data" },
    ]);
    expect(a.warnings.some((w) => w.includes("ghost") && w.includes("つながり"))).toBe(true);
    expect(Script.safeParse(a.value).success).toBe(true);

    const empty = normalizeScenes(
      withScenesRaw([{ component: "mechanism", lineId: "s3-l1", actors, steps: [], ...caption }]),
    );
    expect(scenesOf(empty.value)[0]).toMatchObject({ component: "points" });
    expect(Script.safeParse(empty.value).success).toBe(true);

    const seven = Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, icon: "box", label: "x" }));
    const over = normalizeScenes(
      withScenesRaw([
        {
          component: "mechanism",
          lineId: "s3-l1",
          actors: seven,
          steps: [{ verb: "send", from: "a0", to: "a1", lineId: "s3-l1" }],
          ...caption,
        },
      ]),
    );
    expect(scenesOf(over.value)[0]).toMatchObject({ component: "points" });
    expect(Script.safeParse(over.value).success).toBe(true);
  });

  it("語彙にない動きや、図を始める場面にものがないときは要点に落とす。続きの場面も要点になる", () => {
    const badVerb = normalizeScenes(
      withScenesRaw([
        {
          component: "mechanism",
          lineId: "s3-l1",
          actors,
          steps: [{ verb: "teleport", from: "srv", to: "pc1", lineId: "s3-l1" }],
          ...caption,
        },
        { component: "mechanism", lineId: "s4-l1", actors: [], steps: [], ...caption },
      ]),
    );
    expect(scenesOf(badVerb.value).map((s) => s["component"])).toEqual(["points", "points"]);
    expect(Script.safeParse(badVerb.value).success).toBe(true);

    const noActors = normalizeScenes(
      withScenesRaw([
        { component: "mechanism", lineId: "s3-l1", actors: [], steps: [], ...caption },
      ]),
    );
    expect(scenesOf(noActors.value)[0]).toMatchObject({ component: "points" });
  });

  it("続きの場面で、ものも手順もないもの (動きの無い図) は要点に替える。手順のある続きは残す", () => {
    const { value, warnings } = normalizeScenes(
      withScenesRaw([
        { component: "mechanism", lineId: "s3-l1", actors, steps, ...caption },
        { component: "mechanism", lineId: "s4-l1", actors: [], steps: [], ...caption },
        {
          component: "mechanism",
          lineId: "sh-outro",
          actors: [],
          steps: [],
          ...caption,
        },
      ]),
    );
    expect(Script.safeParse(value).success).toBe(true);
    const scenes = scenesOf(value);
    expect(scenes.map((s) => s["component"])).toEqual(["mechanism", "mechanism", "points"]);
    expect(warnings.filter((w) => w.includes("動きがない場面"))).toEqual([
      expect.stringContaining("sh-outro"),
    ]);
  });

  it("プロンプトに、型の説明と、分散学習と認証の流れの 2 つの例がある。例はそのまま決まりを満たす", () => {
    const guide = sceneGuide();
    expect(guide).toContain("mechanism");
    expect(guide).toContain("3〜6 手順");
    expect(guide).toContain("語りの順");
    expect(guide).toContain("分散学習");
    expect(guide).toContain("認証の流れ");
    for (const verb of [
      "send",
      "broadcast",
      "gather",
      "process",
      "transform",
      "split",
      "merge",
      "compare",
      "reject",
      "store",
      "repeat",
      "highlight",
      "appear",
      "vanish",
    ]) {
      expect(guide).toContain(`\`${verb}\``);
    }
    const examples = [...guide.matchAll(/例 [AB] \([^)]*\): (\{.*?\}\]\}) /g)];
    expect(examples).toHaveLength(2);
  });

  it("構造化出力のスキーマは、入れ子が浅く、長い enum を使わない", () => {
    const schema = withScenes(toLlmJsonSchema(scriptJsonSchema())) as {
      properties: {
        shorts: { properties: { scenes: { items: { properties: Record<string, unknown> } } } };
      };
    };
    const props = schema.properties.shorts.properties.scenes.items.properties;
    expect(props["actors"]).toBeDefined();
    const steps = props["steps"] as {
      items: { properties: Record<string, { type: string; enum?: string[] }> };
    };
    expect(steps.items.properties["targets"]!.type).toBe("string");
    expect(steps.items.properties["verb"]!.enum).toBeUndefined();
    expect(ICON_NAMES.length).toBeGreaterThan(8);
  });
});
