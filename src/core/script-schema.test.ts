import { describe, expect, it } from "vitest";
import { Script, scriptJsonSchema } from "./script-schema.js";

type Draft = {
  speakers: { id: string; role: string }[];
  sections: {
    id: string;
    role: string;
    heading: string;
    visual: Record<string, unknown>;
    lines: { id: string; speaker: string; text: string }[];
  }[];
  shorts: {
    sectionIds: string[];
    hook: { id: string; speaker: string; text: string };
    outro: { id: string; speaker: string; text: string };
  };
  [key: string]: unknown;
};

function section(n: number, role = "detail") {
  return {
    id: `s${n}`,
    role,
    heading: `見出し ${n}`,
    visual: { component: "bullets", items: ["一つ目", "二つ目"] },
    lines: [
      { id: `s${n}-l1`, speaker: "narrator", text: `節 ${n} の一つ目のセリフです。` },
      { id: `s${n}-l2`, speaker: "narrator", text: `節 ${n} の二つ目のセリフです。` },
    ],
  };
}

function validScript(): Draft {
  return {
    schemaVersion: 1,
    topicKey: "github:example/project",
    speakers: [{ id: "narrator", role: "解説" }],
    sections: [section(1, "hook"), section(2, "overview"), section(3), section(4, "caveat")],
    pronunciations: [{ surface: "pnpm", reading: "ピーエヌピーエム" }],
    shorts: {
      sectionIds: ["s2", "s3"],
      hook: { id: "sh-hook", speaker: "narrator", text: "今日はこれを紹介します。" },
      outro: { id: "sh-outro", speaker: "narrator", text: "詳しくは本編で。" },
    },
    metadata: { title: "題名", shortsTitle: "短い題名", summary: "概要", tags: ["tech"] },
  };
}

function messages(script: unknown): string[] {
  const result = Script.safeParse(script);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}

describe("Script", () => {
  it("正しい台本が通る", () => {
    expect(Script.safeParse(validScript()).success).toBe(true);
  });

  it("話し手の不一致が落ちる", () => {
    const script = validScript();
    script.sections[1]!.lines[0]!.speaker = "guest";
    expect(messages(script)).toEqual([expect.stringContaining("sections.1.lines.0.speaker")]);
  });

  it("Shorts の hook の話し手の不一致も落ちる", () => {
    const script = validScript();
    script.shorts.hook.speaker = "guest";
    expect(messages(script)).toEqual([expect.stringContaining("shorts.hook.speaker")]);
  });

  it("セリフの字数の超過が落ちる", () => {
    const script = validScript();
    script.sections[0]!.lines[0]!.text = "あ".repeat(121);
    expect(messages(script)).toEqual([expect.stringContaining("sections.0.lines.0.text")]);
  });

  it("節が 3 つ未満だと落ちる", () => {
    const script = validScript();
    script.sections = script.sections.slice(0, 2);
    script.shorts.sectionIds = ["s2"];
    expect(messages(script)).toEqual([expect.stringContaining("sections")]);
  });

  it("Shorts の節が本編にないと落ちる", () => {
    const script = validScript();
    script.shorts.sectionIds = ["s9"];
    expect(messages(script)).toEqual([expect.stringContaining("shorts.sectionIds.0")]);
  });

  it("Shorts の節が続いていない・順が逆だと落ちる", () => {
    const skipped = validScript();
    skipped.shorts.sectionIds = ["s1", "s3"];
    expect(messages(skipped)).toEqual([expect.stringContaining("続いた節")]);

    const reversed = validScript();
    reversed.shorts.sectionIds = ["s3", "s2"];
    expect(messages(reversed)).toEqual([expect.stringContaining("続いた節")]);
  });

  it("Shorts の節は 3 つ以上選べない", () => {
    const script = validScript();
    script.shorts.sectionIds = ["s1", "s2", "s3"];
    expect(messages(script)).toEqual([expect.stringContaining("shorts.sectionIds")]);
  });

  it("セリフの id の重なりが落ちる", () => {
    const script = validScript();
    script.sections[1]!.lines[0]!.id = "s1-l1";
    expect(messages(script)).toEqual([expect.stringContaining("sections.1.lines.0.id")]);
  });

  it("節の id の重なりが落ちる", () => {
    const script = validScript();
    script.sections[3]!.id = "s1";
    expect(messages(script)).toEqual([expect.stringContaining("sections.3.id")]);
  });

  it("id にパスの区切りを含められない (音声のファイル名に使うため)", () => {
    const script = validScript();
    script.sections[0]!.lines[0]!.id = "../evil";
    expect(messages(script)).toEqual([expect.stringContaining("sections.0.lines.0.id")]);
  });

  it("部品の種類が違うと落ちる", () => {
    const script = validScript();
    script.sections[0]!.visual = { component: "video" };
    expect(messages(script)).not.toEqual([]);
  });
});

describe("scriptJsonSchema", () => {
  it("JSON スキーマが変わっていない", () => {
    expect(scriptJsonSchema()).toMatchSnapshot();
  });
});
