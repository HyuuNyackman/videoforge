import { describe, expect, it, vi } from "vitest";
import type { Candidate } from "../core/index.js";
import type { HistoryEntry } from "../state/index.js";
import { canonicalKey } from "./keys.js";
import type { TopicChooser } from "./model.js";
import { selectTopic, type SelectInput } from "./select.js";

const NOW = new Date("2026-06-30T00:00:00Z");
const TODAY = "2026-06-30";

function repo(name: string, gain: number, extra: Partial<Candidate> = {}): Candidate {
  return {
    key: `github:o/${name}`,
    kind: "repo",
    sourceId: "github-search",
    title: `o/${name}`,
    url: `https://github.com/o/${name}`,
    starsGain: gain,
    ...extra,
  };
}

function article(url: string, extra: Partial<Candidate> = {}): Candidate {
  return { key: canonicalKey(url), kind: "article", sourceId: "rss", title: "記事", url, ...extra };
}

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

function entry(key: string, status: HistoryEntry["status"], date: string): HistoryEntry {
  return { key, status, date, runId: `r-${key}-${date}` };
}

function input(overrides: Partial<SelectInput>): SelectInput {
  return {
    candidates: [],
    history: [],
    exclude: { keywords: [], owners: [], keys: [], domains: [] },
    dedupe: { publishedDays: 90, selectedDays: 3 },
    today: TODAY,
    now: NOW,
    ...overrides,
  };
}

describe("重複の除外", () => {
  it("90 日以内の published を外し、91 日前のものは残る", async () => {
    const result = await selectTopic(
      input({
        candidates: [repo("recent", 900), repo("old", 800), repo("other", 10)],
        history: [
          entry("github:o/recent", "published", daysAgo(90)),
          entry("github:o/old", "published", daysAgo(91)),
        ],
      }),
    );
    expect(result.key).toBe("github:o/old");
  });

  it("3 日以内の selected を外し、4 日前の selected は残る", async () => {
    const result = await selectTopic(
      input({
        candidates: [repo("a", 900), repo("b", 800), repo("c", 10)],
        history: [
          entry("github:o/a", "selected", daysAgo(3)),
          entry("github:o/b", "selected", daysAgo(4)),
        ],
      }),
    );
    expect(result.key).toBe("github:o/b");
  });

  it("同じ実行の selected は外さない (select のやり直しで題材が変わらない)", async () => {
    const result = await selectTopic(
      input({
        candidates: [repo("a", 900), repo("b", 10)],
        history: [{ ...entry("github:o/a", "selected", TODAY), runId: "same" }],
        runId: "same",
      }),
    );
    expect(result.key).toBe("github:o/a");
  });

  it("リポジトリを扱った記録は、そのリポジトリの Issue・PR の URL も外す", async () => {
    const pr = article("https://github.com/o/done/pull/12", { sourceId: "hn" });
    const result = await selectTopic(
      input({
        candidates: [pr, repo("fresh", 1)],
        history: [entry("github:o/done", "published", daysAgo(5))],
      }),
    );
    expect(result.key).toBe("github:o/fresh");
  });

  it("Issue・PR を扱った記録は、リポジトリ自体は外さない", async () => {
    const result = await selectTopic(
      input({
        candidates: [repo("done", 500)],
        history: [
          entry(canonicalKey("https://github.com/o/done/issues/3"), "published", daysAgo(5)),
        ],
      }),
    );
    expect(result.key).toBe("github:o/done");
  });

  it("選べる題材がなければエラー", async () => {
    await expect(
      selectTopic(
        input({
          candidates: [repo("a", 1)],
          history: [entry("github:o/a", "published", daysAgo(1))],
        }),
      ),
    ).rejects.toThrow("選べる題材がありません");
  });
});

describe("除外の一覧", () => {
  const exclude = {
    keywords: ["Crypto"],
    owners: ["Bad-Org"],
    keys: [],
    domains: ["spam.example"],
  };

  it("キーワード・owner・ドメインに当たる題材を外す", async () => {
    const result = await selectTopic(
      input({
        exclude,
        candidates: [
          repo("kw", 900, { description: "a crypto wallet" }),
          { ...repo("x", 800), key: "github:bad-org/x", url: "https://github.com/bad-org/x" },
          article("https://blog.spam.example/post"),
          repo("ok", 1),
        ],
      }),
    );
    expect(result.key).toBe("github:o/ok");
  });

  it("ドメインは前方一致ではなく、末尾が一致するものだけ", async () => {
    const result = await selectTopic(
      input({ exclude, candidates: [article("https://notspam.example/post")] }),
    );
    expect(result.candidate.url).toBe("https://notspam.example/post");
  });
});

describe("URL の正規化", () => {
  it("末尾のスラッシュ、utm_、http と https の違いを同じものにする", () => {
    const a = canonicalKey("https://example.com/post/");
    expect(canonicalKey("https://example.com/post?utm_source=x&utm_medium=y")).toBe(a);
    expect(canonicalKey("http://example.com/post")).toBe(a);
    expect(canonicalKey("http://Example.com/post/#top")).toBe(a);
    expect(canonicalKey("https://example.com/post?id=1")).not.toBe(a);
  });

  it("github の URL は github:<owner>/<repo> の小文字にする", () => {
    expect(canonicalKey("http://github.com/Foo/Bar/")).toBe("github:foo/bar");
    expect(canonicalKey("github:Foo/Bar")).toBe("github:foo/bar");
  });

  it("候補どうしの重複を 1 つにまとめる", async () => {
    const chooser: TopicChooser = { id: "m", choose: vi.fn().mockRejectedValue(new Error("x")) };
    let seen: readonly Candidate[] = [];
    chooser.choose = async (req) => {
      seen = req.candidates;
      throw new Error("x");
    };
    await selectTopic(
      input({
        chooser,
        candidates: [
          article("https://example.com/p/"),
          { ...article("https://example.com/p"), sourceId: "hn" },
          article("http://example.com/p?utm_source=a"),
        ],
      }),
    );
    expect(seen).toHaveLength(1);
  });

  it("履歴の http のキーも、https の候補と同じとみなして外す", async () => {
    const result = await selectTopic(
      input({
        candidates: [article("https://example.com/p"), article("https://example.com/q")],
        history: [entry("http://example.com/p/", "published", daysAgo(1))],
      }),
    );
    expect(result.candidate.url).toBe("https://example.com/q");
  });
});

describe("LLM での選択", () => {
  const candidates = [repo("top", 1000), repo("mid", 100), repo("low", 1)];

  it("LLM が選んだ題材と理由を使う", async () => {
    const chooser: TopicChooser = {
      id: "mock",
      choose: async () => ({ key: "github:o/mid", reason: "面白い" }),
    };
    const result = await selectTopic(input({ candidates, chooser }));
    expect(result).toMatchObject({ key: "github:o/mid", reason: "面白い", method: "llm" });
  });

  it("LLM の失敗で、点数の 1 位になる (警告を残す)", async () => {
    const log = vi.fn();
    const chooser: TopicChooser = {
      id: "mock",
      choose: async () => {
        throw new Error("503");
      },
    };
    const result = await selectTopic(input({ candidates, chooser, log }));
    expect(result).toMatchObject({ key: "github:o/top", method: "score" });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("503"));
  });

  it("候補にないキーや形の違う答えも、点数の 1 位にする", async () => {
    for (const answer of [{ key: "github:o/none", reason: "x" }, { nope: 1 }, null]) {
      const chooser: TopicChooser = { id: "mock", choose: async () => answer };
      const result = await selectTopic(input({ candidates, chooser }));
      expect(result.method).toBe("score");
      expect(result.key).toBe("github:o/top");
    }
  });

  it("LLM に渡すのは上位 5 件だけ", async () => {
    let count = 0;
    const chooser: TopicChooser = {
      id: "mock",
      choose: async (req) => {
        count = req.candidates.length;
        return { key: req.candidates[0]!.key, reason: "r" };
      },
    };
    const many = Array.from({ length: 9 }, (_, i) => repo(`r${i}`, 100 - i));
    await selectTopic(input({ candidates: many, chooser }));
    expect(count).toBe(5);
  });
});

describe("点数", () => {
  it("伸びが大きいものが上に来る", async () => {
    const result = await selectTopic(input({ candidates: [repo("a", 5), repo("b", 500)] }));
    expect(result.key).toBe("github:o/b");
  });

  it("直近 7 日に同じ種類が続いていると、別の種類が上がる", async () => {
    const candidates = [repo("r", 100), article("https://example.com/a")];
    const plain = await selectTopic(input({ candidates }));
    const balanced = await selectTopic(
      input({
        candidates,
        history: [
          entry("github:o/x", "published", daysAgo(2)),
          entry("github:o/y", "published", daysAgo(5)),
        ],
      }),
    );
    expect(plain.key).toBe("github:o/r");
    expect(balanced.candidate.kind).toBe("article");
  });
});

describe("手元のメモの候補", () => {
  const memo = (name: string) =>
    article(`https://memo.example/${name}`, {
      title: "公開の題",
      publishedAt: "2026-06-01T00:00:00Z",
    });
  const news = ["a", "b", "c", "d", "e", "f"].map((n, i) => repo(n, 1000 - i * 100));

  it("点数が低くても、LLM に渡す候補に枠が空き、あとは点数の順", async () => {
    let seen: readonly Candidate[] = [];
    const chooser: TopicChooser = {
      id: "m",
      choose: async (req) => {
        seen = req.candidates;
        return { key: req.candidates[0]!.key, reason: "r" };
      },
    };
    const memos = [memo("1"), memo("2"), memo("3")];
    await selectTopic(
      input({
        candidates: [...news, ...memos],
        chooser,
        reserved: new Set(memos.map((m) => m.key)),
      }),
    );
    expect(seen).toHaveLength(5);
    expect(seen.filter((c) => c.sourceId === "rss")).toHaveLength(2);
    expect(seen.filter((c) => c.sourceId !== "rss").map((c) => c.key)).toEqual([
      "github:o/a",
      "github:o/b",
      "github:o/c",
    ]);
  });

  it("枠がなければ、メモの候補を無条件には優先しない", async () => {
    const result = await selectTopic(input({ candidates: [...news, memo("1")] }));
    expect(result.key).toBe("github:o/a");
  });

  it("選ばれなかったメモの候補のキー (URL) を、ログに出さない", async () => {
    const lines: string[] = [];
    const chooser: TopicChooser = {
      id: "m",
      choose: async () => {
        throw new Error(`失敗 ${memo("1").key}`);
      },
    };
    await selectTopic(
      input({
        candidates: [repo("a", 10), memo("1")],
        chooser,
        reserved: new Set([memo("1").key]),
        log: (m) => lines.push(m),
      }),
    );
    expect(lines.join("\n")).not.toContain("memo.example");
  });
});
