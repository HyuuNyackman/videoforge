import { describe, expect, it } from "vitest";
import { Scene } from "../render/scene.js";
import {
  DEFAULT_TITLE_LIMITS,
  checkCopy,
  checkInsults,
  checkLoop,
  checkOpening,
  checkRoles,
  checkScenes,
  checkVoice,
  checkScript,
  checkShorts,
  checkTitles,
} from "./check.js";
import { fixtureScript } from "./fixture.js";
import { sanitizeProblems } from "./llm-stage.js";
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

  it("製品名の並びだけの一致は写しとしない", () => {
    const shared = "Apple Virtualization Framework などの仮想化の仕組み";
    const { problems } = checkCopy(
      withLine("macOS では Apple Virtualization Framework など を使えます"),
      shared,
    );
    expect(problems.filter((p) => p.code === "copy-run")).toEqual([]);
  });

  it("英数字だけの一致は 50 字以上なら写しとみなす", () => {
    const phrase = "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz";
    const { problems } = checkCopy(
      withLine(`ええと、${phrase}らしいです。`),
      `設定は ${phrase} です`,
    );
    expect(problems.some((p) => p.code === "copy-run" && p.lineId === "s2-l1")).toBe(true);
  });

  it("弾く理由に一致した長さと日本語の字数を出す", () => {
    const { problems } = checkCopy(
      withLine(`ええと、${[...source].slice(5, 40).join("")}らしい`),
      source,
    );
    const run = problems.find((p) => p.code === "copy-run");
    expect(run?.message).toContain("35 字続いています");
    expect(run?.message).toContain("日本語 34 字");
  });

  it("5 文字の並びの重なりが多いと報告する", () => {
    const script = fixtureScript(topic.key);
    const all = script.sections.flatMap((s) => s.lines).map((l) => l.text);
    const { problems, stats } = checkCopy(script, all.join("。"));
    expect(stats.copyRatio).toBeGreaterThan(0.2);
    expect(problems.some((p) => p.code === "copy-ngram")).toBe(true);
  });

  it("重なりの誤りに、前回の率と言い換えの指示を添え、元の本文は引用しない", () => {
    const script = fixtureScript(topic.key);
    const lines = script.sections.flatMap((s) => s.lines).map((l) => l.text);
    const { problems, stats } = checkCopy(script, lines.join("。"));
    const message = problems.find((p) => p.code === "copy-ngram")!.message;
    expect(message).toContain(`前回の重なり ${(stats.copyRatio * 100).toFixed(0)}%`);
    expect(message).toContain("上限 20%");
    expect(message).toContain("元の記事・メモの語順と文の作りを避け");
    expect(message).toContain("数字と固有名詞以外はすべて自分の言葉で言い換える");
    expect(message).toContain("重なりを 10% 以下にする目標");
    for (const line of lines) expect(message).not.toContain(line);
    // 作り直しに添える形に整えても、指示は切れない
    expect(sanitizeProblems([message])[0]).toBe(message);
  });

  it("元の本文と関係のない台本は通る", () => {
    expect(checkScript(fixtureScript(topic.key), topic).ok).toBe(true);
  });

  describe("持ち主のメモの本文", () => {
    const script = fixtureScript(topic.key);
    const lines = script.sections.flatMap((s) => s.lines).map((l) => l.text);

    it("メモと表現が重なっても、重なりの率には入れない", () => {
      const withMemo = checkCopy(script, "", lines.join("。"));
      expect(withMemo.stats.copyRatio).toBe(0);
      expect(withMemo.problems.some((p) => p.code === "copy-ngram")).toBe(false);
    });

    it("同じ表現が第三者の記事にあれば、メモがあっても重なりとして弾く", () => {
      const { problems, stats } = checkCopy(script, lines.join("。"), "メモの別の文章です。");
      expect(stats.copyRatio).toBeGreaterThan(0.2);
      expect(problems.some((p) => p.code === "copy-ngram")).toBe(true);
    });

    it("メモの文をそのまま読み上げると、連続一致で弾く", () => {
      const memo = "この道具は小さな部品を組み合わせて画面を作るためのライブラリで設定は一つです。";
      const { problems } = checkCopy(withLine(`ええと、${memo}`), "", memo);
      expect(problems.some((p) => p.code === "copy-run" && p.lineId === "s2-l1")).toBe(true);
    });

    it("topic のメモの本文は、記事の本文と別に扱う", () => {
      const memoTopic = { ...topic, materials: { memoBody: lines.join("。") } };
      const result = checkScript(script, memoTopic);
      expect(result.stats.copyRatio).toBe(0);
      expect(result.problems.some((p) => p.code === "copy-ngram")).toBe(false);
    });
  });

  describe("率の数え方", () => {
    it("数字・製品名・技術用語 (英数字の語) だけが共通でも、重なりとして数えない", () => {
      const script = withLine("Docker VMM と Docker Desktop 4.101 の話です");
      const { stats } = checkCopy(script, "Docker VMM Docker Desktop 4.101 Docker VMM Docker");
      expect(stats.copyRatio).toBe(0);
    });

    it("英数字の語をはさんだ並びは、語をまたいで数えない", () => {
      const script = withLine("速さ広ABC違い早");
      const { stats } = checkCopy(script, "速さ広XYZ違い早");
      expect(stats.copyRatio).toBe(0);
    });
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
    script.shorts.outro.text = "ビルドの半分は、本編で確かめられます。";
    expect(checkOpening(script, terms)).toEqual([]);
    expect(checkScript(script, topic, { insultTerms: [], preambleTerms: terms }).ok).toBe(true);
  });

  it("最初の文が問いかけで終わると報告する (本編の冒頭と hook の両方)", () => {
    const script = fixtureScript(topic.key);
    script.sections[0]!.lines[0]!.text = "準備はできていますか？";
    script.shorts.hook.text = "更新は済んでいますか?";
    expect(checkOpening(script, terms)).toEqual([
      expect.objectContaining({ code: "opening-question", lineId: "s1-l1" }),
      expect.objectContaining({ code: "opening-question", lineId: "sh-hook" }),
    ]);
  });

  it("答えを言い切る最初の文は通す", () => {
    const script = fixtureScript(topic.key);
    script.sections[0]!.lines[0]!.text = "準備は要りません。鍵の更新だけで足ります。";
    expect(checkOpening(script, [])).toEqual([]);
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

describe("題とサムネイルの文字の検査", () => {
  const withTitle = (title: string, thumbnailText?: string) => {
    const script = fixtureScript(topic.key);
    script.metadata.title = title;
    if (thumbnailText === undefined) delete script.metadata.thumbnailText;
    else script.metadata.thumbnailText = thumbnailText;
    return script;
  };

  it("製品の名前を含む題と、上限内のサムネイルの文字は通る", () => {
    const script = withTitle("Claude Code で作業を速くする方法", "作業が速い");
    expect(checkTitles(script, DEFAULT_TITLE_LIMITS)).toEqual([]);
  });

  it("カタカナの固有名詞も、名前を含むと見る", () => {
    expect(
      checkTitles(withTitle("クロードで作業を速くする", "作業が速い"), DEFAULT_TITLE_LIMITS),
    ).toEqual([]);
  });

  it("名前の無い題を見つける", () => {
    const problems = checkTitles(withTitle("すごい道具の話", "道具"), DEFAULT_TITLE_LIMITS);
    expect(problems.map((p) => p.code)).toEqual(["title-no-name"]);
  });

  it("サムネイルの文字が無いと見つける", () => {
    const problems = checkTitles(withTitle("Zod の使い方"), DEFAULT_TITLE_LIMITS);
    expect(problems.map((p) => p.code)).toEqual(["thumbnail-missing"]);
  });

  it("サムネイルの文字が上限を超えると見つける。空白は数えない", () => {
    const limits = { thumbnailMaxChars: 18 };
    expect(checkTitles(withTitle("Zod の使い方", "あ".repeat(18)), limits)).toEqual([]);
    expect(checkTitles(withTitle("Zod の使い方", `${"あ ".repeat(18)}`), limits)).toEqual([]);
    const problems = checkTitles(withTitle("Zod の使い方", "あ".repeat(19)), limits);
    expect(problems.map((p) => p.code)).toEqual(["thumbnail-long"]);
  });

  it("checkScript に入ると、作り直しの問題として返す", () => {
    const { ok, problems } = checkScript(withTitle("すごい道具の話", "あ".repeat(20)), topic);
    expect(ok).toBe(false);
    expect(problems.map((p) => p.code)).toEqual(["title-no-name", "thumbnail-long"]);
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
    script.shorts.outro.text = "答えは、ビルドの時間が半分です。くわしくは本編で。";
    expect(checkLoop(script)).toEqual([]);
  });

  it("冒頭の語を 1 つも含まない最後の文は、冒頭に戻っていないと報告する", () => {
    const script = fixtureScript(topic.key);
    script.shorts.hook.text = "鍵更新で、準備はできていますか？";
    script.shorts.outro.text = "対象方式への更新手順を今すぐ確認しましょう。";
    expect(checkLoop(script)).toEqual([
      expect.objectContaining({ code: "loop-unlinked", lineId: "sh-outro" }),
    ]);
    expect(checkScript(script, topic).ok).toBe(false);
  });

  it("冒頭がひらがなだけなら、つなぎの検査はしない", () => {
    const script = fixtureScript(topic.key);
    script.shorts.hook.text = "ねえ、ほんとに?";
    script.shorts.outro.text = "また会いましょう。";
    expect(checkLoop(script)).toEqual([]);
  });
});

describe("checkVoice", () => {
  it("語りに「材料」という語があると問題にする", () => {
    const problems = checkVoice(withLine("利用者の数は、材料には書かれていません。"));
    expect(problems.some((p) => p.code === "material-word" && p.lineId === "s2-l1")).toBe(true);
  });

  it("分からないと言う文は、台本全体で 1 文まで", () => {
    const script = fixtureScript(topic.key);
    script.sections[1]!.lines[0]!.text = "価格は公式の発表では触れられていません。";
    expect(checkVoice(script).filter((p) => p.code === "unknown-lines")).toEqual([]);
    script.sections[2]!.lines[0]!.text = "対応する版は分かりません。";
    expect(checkVoice(script).some((p) => p.code === "unknown-lines")).toBe(true);
  });

  it("推量・不明の語を含む文が半分を超えたら問題にする", () => {
    const script = fixtureScript(topic.key);
    const lines = script.sections.flatMap((s) => s.lines);
    lines.forEach((line, i) => {
      if (i < lines.length - 1) line.text = "速くなると考えられます。";
    });
    expect(checkVoice(script).some((p) => p.code === "hedged")).toBe(true);
    expect(checkVoice(fixtureScript(topic.key))).toEqual([]);
  });
});

describe("checkScenes", () => {
  const withPoints = (count: number) => {
    const script = fixtureScript(topic.key);
    script.shorts.scenes = Array.from({ length: count }, (_, i) => ({
      component: "points" as const,
      lineIds: [`p${i}`],
      items: ["要点"],
    }));
    return script;
  };

  it("要点の場面は 1 つまで", () => {
    expect(checkScenes(withPoints(1))).toEqual([]);
    expect(checkScenes(withPoints(2)).map((p) => p.code)).toEqual(["points-heavy"]);
  });

  const scene = (component: string, extra: Record<string, unknown>, lineId = "x1") =>
    ({ component, lineIds: [lineId], ...extra }) as never;
  const benefits = scene("benefits", {
    benefits: [
      { icon: "zap", head: "速さ", text: "速くなる" },
      { icon: "shield", head: "分離", text: "分けて動く" },
      { icon: "check", head: "安定", text: "安定して動く" },
    ],
  });
  const withScenes = (...scenes: never[]) => {
    const script = fixtureScript(topic.key);
    script.shorts.scenes = scenes;
    return script;
  };

  it("メリット列挙があれば、要点と単独の数字の場面は使わない", () => {
    const points = scene("points", { items: ["要点", "要点 2"] }, "p1");
    const counter = scene("counter", { value: 7, unit: "倍", chips: [] }, "c1");
    expect(checkScenes(withScenes(benefits, points)).map((p) => p.code)).toEqual(["points-heavy"]);
    expect(checkScenes(withScenes(benefits, counter)).map((p) => p.code)).toEqual([
      "counter-standalone",
    ]);
    // 数が主役の題材では、数字の場面を 1 回まで使える
    expect(checkScenes(withScenes(counter))).toEqual([]);
    expect(
      checkScenes(
        withScenes(counter, scene("counter", { value: 3, unit: "倍", chips: [] }, "c2")),
      ).map((p) => p.code),
    ).toEqual(["counter-standalone"]);
  });

  it("積み重ねは、層が主題のときの 1 回まで。前と後があれば使わない", () => {
    const stack = scene("stack", {
      layers: [
        { icon: "box", label: "a" },
        { icon: "box", label: "b" },
      ],
    });
    const beforeafter = scene(
      "beforeafter",
      {
        rows: [
          { label: "a", before: "遅い", after: "速い" },
          { label: "b", before: "古い", after: "新しい" },
        ],
      },
      "b1",
    );
    expect(checkScenes(withScenes(stack))).toEqual([]);
    expect(checkScenes(withScenes(stack, beforeafter)).map((p) => p.code)).toEqual([
      "stack-misuse",
    ]);
  });

  it("前と後は、前後の字数が離れていたら作り直させる", () => {
    const row = (before: string, after: string) => ({ label: "環境", before, after });
    const rows = (...r: ReturnType<typeof row>[]) => scene("beforeafter", { rows: r }, "b1");
    // 差が 2 字以内、または 1.5 倍以内ならよい
    expect(
      checkScenes(
        withScenes(
          rows(row("遅い", "速い"), row("遅い", "ふつう"), row("WSL 2・Hyper-V", "Docker VMM")),
        ),
      ),
    ).toEqual([]);
    const bad = checkScenes(withScenes(rows(row("遅い", "とても速くなった"), row("A", "B"))));
    expect(bad.map((p) => p.code)).toEqual(["beforeafter-unbalanced"]);
    expect(bad[0]!.message).toContain("短く言い換えて");
  });
});

describe("checkShorts: 1 分以内・場面の数・つかみ", () => {
  const withHook = (text: string) => {
    const script = fixtureScript(topic.key);
    return { ...script, shorts: { ...script.shorts, hook: { ...script.shorts.hook, text } } };
  };

  it("語りが上限の字数を超えたら作り直させる", () => {
    const script = fixtureScript(topic.key);
    expect(checkShorts(script, { thumbnailMaxChars: 18, shortsMaxChars: 10_000 })).toEqual([]);
    expect(
      checkShorts(script, { thumbnailMaxChars: 18, shortsMaxChars: 5 }).map((p) => p.code),
    ).toContain("shorts-too-long");
  });

  it("場面は 4〜6 個", () => {
    const script = fixtureScript(topic.key);
    const scenes = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        Scene.parse({ component: "points", lineIds: [`p${i}`], items: ["a", "b"] }),
      );
    const codes = (count: number) =>
      checkShorts(
        { ...script, shorts: { ...script.shorts, scenes: scenes(count) } },
        { thumbnailMaxChars: 18 },
      ).map((p) => p.code);
    expect(codes(3)).toContain("scenes-count");
    expect(codes(4)).not.toContain("scenes-count");
    expect(codes(6)).not.toContain("scenes-count");
    expect(codes(7)).toContain("scenes-count");
  });

  it("つかみの 1 文目が「一般提供になりました」だけなら断り、得られることを言えば通る", () => {
    const limits = { thumbnailMaxChars: 18 };
    expect(
      checkShorts(withHook("Docker VMM が一般提供になりました。"), limits).map((p) => p.code),
    ).toContain("hook-announce-only");
    expect(
      checkShorts(withHook("Docker VMM で、どの OS でも Docker が同じ仕組みで動きます。"), limits),
    ).toEqual([]);
    expect(
      checkShorts(withHook("Docker VMM の一般提供で、OS ごとの違いが 1 つで済みます。"), limits),
    ).toEqual([]);
  });
});
