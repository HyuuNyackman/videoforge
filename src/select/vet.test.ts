import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { Candidate } from "../core/index.js";
import type { RepoFacts } from "../sources/index.js";
import { matchExclude } from "./exclude.js";
import { CHOOSER_CANDIDATES, NoCandidateError, selectTopic, type SelectInput } from "./select.js";
import { parseVetConfig, vetCandidates, type VetOptions } from "./vet.js";
import type { TopicChooser } from "./model.js";

const NOW = new Date("2026-12-01T00:00:00Z");
const config = parseVetConfig(
  JSON.parse(await readFile(new URL("../../config/vet.json", import.meta.url), "utf8")),
);

const GOOD_README = `# Tool\n\n${"This library parses configuration files and explains each option in detail. ".repeat(10)}`;
const DOWNLOAD_README = `# App\n\n${"Fast and small. ".repeat(40)}\n\n[Download for Windows](https://github.com/o/app/releases/download/v1/app.exe)`;

function repo(name: string, extra: Partial<Candidate> = {}): Candidate {
  return {
    key: `github:o/${name}`,
    kind: "repo",
    sourceId: "github-search",
    title: `o/${name}`,
    url: `https://github.com/o/${name}`,
    stars: 500,
    starsGain: 10,
    publishedAt: "2026-06-01T00:00:00Z",
    ...extra,
  };
}

const OLD_AUTHOR = "2020-01-01T00:00:00Z";

function options(facts: Record<string, RepoFacts | Error>): VetOptions & {
  loadFacts: ReturnType<typeof vi.fn>;
} {
  const loadFacts = vi.fn(async (key: string) => {
    const f = facts[key] ?? { authorCreatedAt: OLD_AUTHOR, readme: GOOD_README };
    if (f instanceof Error) throw f;
    return f;
  });
  return { config, loadFacts };
}

const ctx = (log: (m: string) => void = () => {}) => ({ now: NOW, want: 5, log });

describe("足切り", () => {
  it("作られて 1 週間で星 1 万のリポジトリを外す", async () => {
    const surge = repo("victory", {
      stars: 11_256,
      publishedAt: "2026-11-24T00:00:00Z",
      description: "Xbox Series 互換レイヤーを NVIDIA 向けに調整",
    });
    const opts = options({});
    const logs: string[] = [];
    const result = await vetCandidates(
      [surge],
      opts,
      ctx((m) => logs.push(m)),
    );
    expect(result).toEqual([]);
    expect(logs.join("\n")).toContain("star-surge");
    // API は呼ばない
    expect(opts.loadFacts).not.toHaveBeenCalled();
  });

  it("普通に伸びていて README が充実したリポジトリは残る", async () => {
    const good = repo("good", { stars: 5000, publishedAt: "2025-01-01T00:00:00Z" });
    expect(await vetCandidates([good], options({}), ctx())).toEqual([good]);
  });

  it("新しいが星の増えが穏やかなリポジトリは残る", async () => {
    const young = repo("young", { stars: 900, publishedAt: "2026-11-11T00:00:00Z" });
    expect(await vetCandidates([young], options({}), ctx())).toEqual([young]);
  });

  it("配布物のダウンロードを促す README を外す", async () => {
    const app = repo("app");
    const logs: string[] = [];
    const result = await vetCandidates(
      [app],
      options({ "github:o/app": { authorCreatedAt: OLD_AUTHOR, readme: DOWNLOAD_README } }),
      ctx((m) => logs.push(m)),
    );
    expect(result).toEqual([]);
    expect(logs.join("\n")).toContain("download-link");
  });

  it("README が薄い・ないものを外す", async () => {
    const result = await vetCandidates(
      [repo("thin"), repo("none")],
      options({
        "github:o/thin": { authorCreatedAt: OLD_AUTHOR, readme: "# thin" },
        "github:o/none": { authorCreatedAt: OLD_AUTHOR },
      }),
      ctx(),
    );
    expect(result).toEqual([]);
  });

  it("作者のアカウントが新しいものを外す", async () => {
    const logs: string[] = [];
    const result = await vetCandidates(
      [repo("fresh")],
      options({
        "github:o/fresh": { authorCreatedAt: "2026-10-20T00:00:00Z", readme: GOOD_README },
      }),
      ctx((m) => logs.push(m)),
    );
    expect(result).toEqual([]);
    expect(logs.join("\n")).toContain("new-author");
  });

  it("題・説明・README に語があるものを外す。cheatsheet のような別の語は外さない", async () => {
    const result = await vetCandidates(
      [
        repo("a", { description: "Free keygen for everything" }),
        repo("b", { description: "A Nintendo Switch emulator" }),
        repo("c", { description: "git cheatsheet and tips" }),
        repo("d"),
      ],
      options({
        "github:o/d": { authorCreatedAt: OLD_AUTHOR, readme: `${GOOD_README}\nhow to crack it` },
      }),
      ctx(),
    );
    expect(result.map((c) => c.key)).toEqual(["github:o/c"]);
  });

  it("政治・宗教・思想・技術の規制の題材を外し、理由を件数でログに出す", async () => {
    const logs: string[] = [];
    const result = await vetCandidates(
      [
        repo("a", { description: "参院選の候補者を比べる選挙情報のまとめ" }),
        repo("b", { description: "A political party membership manager" }),
        repo("c", { description: "宗教の教義を検索するアプリ" }),
        repo("d", { description: "EU AI Act の要点を解説するリポジトリ" }),
        repo("e", { description: "AI法規制の動向まとめ" }),
        repo("f", { description: "Raft の leader election を学ぶ実装" }),
        repo("g", { description: "A fast JSON parser" }),
      ],
      options({
        "github:o/f": { authorCreatedAt: OLD_AUTHOR, readme: GOOD_README },
      }),
      ctx((m) => logs.push(m)),
    );
    expect(result.map((c) => c.key)).toEqual(["github:o/f", "github:o/g"]);
    const log = logs.join("\n");
    expect(log).toContain("policy:選挙");
    expect(log).toContain("policy 5 件");
  });

  it("README に政治・宗教の語があるものも外す", async () => {
    const result = await vetCandidates(
      [repo("p")],
      options({
        "github:o/p": {
          authorCreatedAt: OLD_AUTHOR,
          readme: `${GOOD_README}\nThis project supports a political party campaign.`,
        },
      }),
      ctx(),
    );
    expect(result).toEqual([]);
  });

  it("情報を取れないものは通さず、通った件数が足りたら残りは見ない", async () => {
    const opts = options({ "github:o/err": new Error("boom") });
    const list = [repo("err"), repo("ok1"), repo("ok2"), repo("ok3")];
    const result = await vetCandidates(list, opts, { now: NOW, want: 2 });
    expect(result.map((c) => c.key)).toEqual(["github:o/ok1", "github:o/ok2"]);
    expect(opts.loadFacts).toHaveBeenCalledTimes(3);
  });

  it("API を呼ぶ候補は maxChecked 件まで", async () => {
    const opts = options({});
    opts.config = { ...config, maxChecked: 2 };
    const result = await vetCandidates([repo("a"), repo("b"), repo("c")], opts, ctx());
    expect(result).toHaveLength(2);
    expect(opts.loadFacts).toHaveBeenCalledTimes(2);
  });

  it("リポジトリ以外は題と説明の語だけを見る", async () => {
    const article: Candidate = {
      key: "https://example.com/a",
      kind: "article",
      sourceId: "rss",
      title: "記事",
      url: "https://example.com/a",
    };
    const opts = options({});
    expect(await vetCandidates([article], opts, ctx())).toEqual([article]);
    expect(opts.loadFacts).not.toHaveBeenCalled();
  });
});

describe("選定への組み込み", () => {
  const bad = repo("bad", { starsGain: 9000, stars: 11_256, publishedAt: "2026-11-24T00:00:00Z" });
  const thin = repo("thin", { starsGain: 800 });
  const good = repo("good", { starsGain: 100 });
  function input(overrides: Partial<SelectInput>): SelectInput {
    return {
      candidates: [bad, thin, good],
      history: [],
      exclude: { keywords: [], owners: [], keys: [], domains: [] },
      dedupe: { publishedDays: 90, selectedDays: 3 },
      today: "2026-12-01",
      now: NOW,
      vet: options({ "github:o/thin": { authorCreatedAt: OLD_AUTHOR, readme: "# x" } }),
      ...overrides,
    };
  }

  it("LLM が失敗したとき、足切りを通った候補の 1 位を選ぶ", async () => {
    const chooser: TopicChooser = {
      id: "x",
      choose: async () => Promise.reject(new Error("down")),
    };
    const result = await selectTopic(input({ chooser, log: () => {} }));
    expect(result).toMatchObject({ key: "github:o/good", method: "score" });
  });

  it("LLM には、足切りを通った候補だけを渡す", async () => {
    const choose = vi.fn(async () => ({ key: "github:o/good", reason: "r" }));
    await selectTopic(input({ chooser: { id: "x", choose } }));
    const keys = (
      choose.mock.calls[0] as unknown as [{ candidates: Candidate[] }]
    )[0].candidates.map((c) => c.key);
    expect(keys).toEqual(["github:o/good"]);
    expect(CHOOSER_CANDIDATES).toBeGreaterThan(1);
  });

  it("全部外れたら NoCandidateError", async () => {
    await expect(selectTopic(input({ candidates: [bad, thin] }))).rejects.toBeInstanceOf(
      NoCandidateError,
    );
  });
});

describe("除外の一覧のキー", () => {
  it("config/exclude.json で victory-nvidia は足切りと関係なく外れる", async () => {
    const exclude = JSON.parse(
      await readFile(new URL("../../config/exclude.json", import.meta.url), "utf8"),
    );
    const c = repo("x", { key: "github:Trustno1-Coder/Victory-Nvidia" });
    expect(matchExclude(c, { keywords: [], owners: [], domains: [], ...exclude })).toMatch(/^key:/);
  });
});
