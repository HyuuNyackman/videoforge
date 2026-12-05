import { describe, expect, it } from "vitest";
import { MEANING_COLORS, SCENE_PALETTES, paletteFor, patternFor } from "./scene-colors.js";
import { lookOf, topicName, withTopicLook } from "./scene-look.js";
import type { RenderVisual, Timeline, TopicCard } from "./schema.js";

const topic = (title: string, extra: Partial<TopicCard> = {}): TopicCard => ({
  kind: "news",
  title,
  facts: [],
  ...extra,
});

const line = (id: string) => ({ id, text: id, startMs: 0, durationMs: 1000 });
const timeline = (visuals: (RenderVisual | undefined)[]): Timeline => ({
  durationMs: 1000,
  segments: visuals.map((visual, i) => ({
    id: `s${i}`,
    ...(visual === undefined ? {} : { visual }),
    startMs: 0,
    durationMs: 1000,
    lines: [line(`l${i}`)],
  })),
});

describe("色の決まり", () => {
  it("主色は、題材の名前から決まる。同じ名前なら同じ色", () => {
    expect(paletteFor("sift")).toEqual(paletteFor("sift"));
    const mains = new Set(Array.from({ length: 60 }, (_, i) => paletteFor(`題${i}`).main));
    expect(mains.size).toBe(SCENE_PALETTES.length);
  });

  it("主色は、意味のある色 (赤・緑・黄) と別の色", () => {
    const meaning = new Set<string>(Object.values(MEANING_COLORS));
    for (const p of SCENE_PALETTES) {
      expect(meaning.has(p.main)).toBe(false);
      expect(meaning.has(p.sub)).toBe(false);
    }
  });
});

describe("背景の模様", () => {
  it.each([
    ["依存パッケージの悪い更新に備える 鍵", "shield"],
    ["起動が速い新しい実行環境", "speed"],
    ["ファイル 1 つで動くデータベース", "grid"],
    ["通信がつながる仕組み", "network"],
    ["新しい AI モデルが登場", "ai"],
    ["サービスをつなぐ CI の自動化", "pipeline"],
    ["高速なコマンドラインツール", "speed"],
    ["新しいエディタを試す", "dots"],
  ] as const)("%s は %s", (text, pattern) => {
    expect(patternFor(text)).toBe(pattern);
  });
});

describe("題の言葉", () => {
  it("題材の名前は、題の字数に収める。サムネイルの文字があればそれを使う", () => {
    expect([...topicName(topic("あ".repeat(40)))]).toHaveLength(16);
    expect(topicName(topic("長い題名", { thumbnail: "短い" }))).toBe("短い");
  });

  it("題の無いつかみは題材の名前を題にし、締めには冒頭の題の言葉を入れる", () => {
    const look = lookOf(topic("sift を試す"));
    const hook = (title?: string): RenderVisual => ({
      component: "hook",
      removed: [],
      lit: [{ icon: "zap", label: "速い" }],
      ...(title === undefined ? {} : { title }),
    });
    const outro: RenderVisual = { component: "outro", question: "どう?" };
    const a = withTopicLook(timeline([hook("Bolt"), outro]), look).segments;
    expect(a[0]!.visual).toMatchObject({ title: "Bolt" });
    expect(a[1]!.visual).toMatchObject({ title: "Bolt" });
    const b = withTopicLook(timeline([hook(), outro]), look).segments;
    expect(b[0]!.visual).toMatchObject({ title: "sift を試す" });
    expect(b[1]!.visual).toMatchObject({ title: "sift を試す" });
  });

  it("つかみには、題材の背景の模様を入れる (通信の表現を選ぶ)。締めには入れない", () => {
    const hook: RenderVisual = { component: "hook", removed: [], lit: [] };
    const outro: RenderVisual = { component: "outro", question: "?" };
    const pattern = (title: string) =>
      withTopicLook(timeline([hook, outro]), lookOf(topic(title))).segments[0]!.visual;
    expect(pattern("新しいエディタ")).toMatchObject({ pattern: "dots" });
    expect(pattern("分散ネットワークの話")).toMatchObject({ pattern: "network" });
    expect(pattern("認証の安全")).toMatchObject({ pattern: "shield" });
    const closing = withTopicLook(timeline([hook, outro]), lookOf(topic("認証の安全")));
    expect(closing.segments[1]!.visual).not.toHaveProperty("pattern");
  });
});
