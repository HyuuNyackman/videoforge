import { describe, expect, it } from "vitest";
import {
  checkCopy,
  checkInsults,
  checkLoop,
  checkOpening,
  checkRoles,
  checkScript,
} from "./check.js";
import { fixtureScript } from "./fixture.js";
import { topic } from "./testing.js";

function withLine(text: string) {
  const script = fixtureScript(topic.key);
  script.sections[1]!.lines[0]!.text = text;
  return script;
}

describe("checkCopy", () => {
  const source =
    "この道具は小さな部品を組み合わせて画面を作るためのライブラリで、設定は一つのファイルにまとめます。";

  it("30 字の一致を写しとして見つける", () => {
    const copied = [...source].slice(5, 35).join("");
    expect([...copied]).toHaveLength(30);
    const { problems } = checkCopy(withLine(`ええと、${copied}らしいです。`), source);
    expect(problems.some((p) => p.code === "copy-run" && p.lineId === "s2-l1")).toBe(true);
  });

  it("29 字の一致は写しとしない", () => {
    const copied = [...source].slice(5, 34).join("");
    const { problems } = checkCopy(withLine(`ええと、${copied}らしいです。`), source);
    expect(problems.filter((p) => p.code === "copy-run")).toEqual([]);
  });

  it("空白と全角・半角の違いを無視して比べる", () => {
    const { problems } = checkCopy(
      withLine(
        "Ｚｏｄ は 小さな部品を 組み合わせて画面を作るための ライブラリで、設定は一つのファイル",
      ),
      "zod は小さな部品を組み合わせて画面を作るためのライブラリで、設定は一つのファイルにまとめる",
    );
    expect(problems.some((p) => p.code === "copy-run")).toBe(true);
  });

  it("5 文字の並びの重なりが多いと報告する", () => {
    const script = fixtureScript(topic.key);
    const all = script.sections.flatMap((s) => s.lines).map((l) => l.text);
    const { problems, stats } = checkCopy(script, all.join("。"));
    expect(stats.copyRatio).toBeGreaterThan(0.2);
    expect(problems.some((p) => p.code === "copy-ngram")).toBe(true);
  });

  it("元の本文と関係のない台本は通る", () => {
    expect(checkScript(fixtureScript(topic.key), topic).ok).toBe(true);
  });
});

describe("checkRoles", () => {
  it("usecase と caveat の節がなければ問題にする", () => {
    const script = fixtureScript(topic.key);
    script.sections = script.sections.filter((s) => s.role !== "usecase" && s.role !== "caveat");
    expect(checkRoles(script).map((p) => p.message)).toEqual([
      expect.stringContaining("usecase"),
      expect.stringContaining("caveat"),
    ]);
  });
});

describe("checkInsults", () => {
  const terms = ["無能", "scam", "ダメダメ"];

  it("侮辱の語があるセリフを、id つきで報告する", () => {
    const script = fixtureScript(topic.key);
    script.sections[1]!.lines[0]!.text = "作者は無能なので、このライブラリはダメダメです。";
    const problems = checkInsults(script, terms);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ code: "insult", lineId: script.sections[1]!.lines[0]!.id });
    expect(checkScript(script, topic, { insultTerms: terms }).ok).toBe(false);
  });

  it("普通の台本と、語の設定がないときは通る。英単語は語の一部では当てない", () => {
    const script = fixtureScript(topic.key);
    expect(checkInsults(script, terms)).toEqual([]);
    script.sections[1]!.lines[0]!.text = "Scammer という名前の別のライブラリとは無関係です。";
    expect(checkInsults(script, terms)).toEqual([]);
    expect(checkScript(script, topic).ok).toBe(true);
  });
});

describe("checkOpening", () => {
  const terms = ["こんにちは", "今日は", "ニュースです"];

  it("本編の最初のセリフが前置きで始まると報告する", () => {
    const script = fixtureScript(topic.key);
    script.sections[0]!.lines[0]!.text = "こんにちは、今日は新しい道具を紹介します。";
    const problems = checkOpening(script, terms);
    expect(problems).toEqual([expect.objectContaining({ code: "preamble", lineId: "s1-l1" })]);
    expect(checkScript(script, topic, { insultTerms: [], preambleTerms: terms }).ok).toBe(false);
  });

  it("Shorts の hook が前置きで始まると報告する (「」で始まっていても)", () => {
    const script = fixtureScript(topic.key);
    script.shorts.hook.text = "「ニュースです。小さな道具が出ました。";
    expect(checkOpening(script, terms)).toEqual([
      expect.objectContaining({ code: "preamble", lineId: "sh-hook" }),
    ]);
  });

  it("結論・事実・数字で始まる台本は通る。前置きの語が途中にあるだけなら通す", () => {
    const script = fixtureScript(topic.key);
    script.sections[0]!.lines[0]!.text = "この道具で、ビルドの時間は半分になりました。";
    script.shorts.hook.text = "ビルドは半分に。今日は別の話です。";
    expect(checkOpening(script, terms)).toEqual([]);
    expect(checkScript(script, topic, { insultTerms: [], preambleTerms: terms }).ok).toBe(true);
  });

  it("前置きの語の設定がないときは検査しない", () => {
    const script = fixtureScript(topic.key);
    script.sections[0]!.lines[0]!.text = "こんにちは、と始めます。";
    expect(checkOpening(script, [])).toEqual([]);
    expect(checkScript(script, topic).ok).toBe(true);
  });
});

describe("記事の本文の写しの検査", () => {
  const body =
    "この記事では、新しい仕組みによって、ビルドの時間が半分になったことを、順を追って説明しています。";
  const articleTopic = { ...topic, materials: { articleBody: body } };

  it("台本が本文の表現をそのまま写していると見つける", () => {
    const script = withLine(body);
    const { problems } = checkScript(script, articleTopic);
    expect(problems.some((p) => p.code === "copy-run" && p.lineId === "s2-l1")).toBe(true);
  });

  it("本文がなければ、同じセリフでも写しとは見ない", () => {
    const { problems } = checkScript(withLine(body), topic);
    expect(problems.filter((p) => p.code === "copy-run")).toEqual([]);
  });
});

describe("checkLoop", () => {
  it("最後の文が冒頭の hook と同じなら報告する", () => {
    const script = fixtureScript(topic.key);
    script.shorts.outro.text = script.shorts.hook.text;
    expect(checkLoop(script)).toEqual([
      expect.objectContaining({ code: "loop-copy", lineId: "sh-outro" }),
    ]);
    expect(checkScript(script, topic).ok).toBe(false);
  });

  it("記号や空白だけが違う同じ文も、同じ文とみなす", () => {
    const script = fixtureScript(topic.key);
    script.shorts.hook.text = "ビルドは半分に。";
    script.shorts.outro.text = "ビルドは 半分に！";
    expect(checkLoop(script)).toEqual([]);
    script.shorts.outro.text = "ビルドは半分に。";
    expect(checkLoop(script)).toHaveLength(1);
  });

  it("冒頭に戻りつつ言い回しを変えた最後の文は通す", () => {
    const script = fixtureScript(topic.key);
    script.shorts.hook.text = "ビルドの時間は、どれだけ短くなる?";
    script.shorts.outro.text = "答えは半分です。くわしくは本編で。";
    expect(checkLoop(script)).toEqual([]);
  });
});
