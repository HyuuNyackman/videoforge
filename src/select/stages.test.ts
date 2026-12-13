import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseConfig, type Candidate, type StageContext } from "../core/index.js";
import type { Source } from "../sources/index.js";
import type { StateData } from "../state/index.js";
import { loadVaultInboxCandidates } from "../inbox/index.js";
import { createCollectStage, createSelectStage, type SelectDeps } from "./stages.js";

const NOW = new Date("2026-06-30T03:00:00Z");

function cand(name: string, gain: number): Candidate {
  return {
    key: `github:o/${name}`,
    kind: "repo",
    sourceId: "github-search",
    title: `o/${name}`,
    url: `https://github.com/o/${name}`,
    starsGain: gain,
  };
}

function source(id: string, result: Candidate[] | Error): Source {
  return {
    id,
    fetchCandidates: async () => {
      if (result instanceof Error) throw result;
      return result;
    },
    fetchDetail: async (c) => ({ excerpt: `本文 ${c.title}` }),
  };
}

async function setup(dryRun = false) {
  const runDir = await mkdtemp(join(tmpdir(), "vf-select-"));
  const lines: string[] = [];
  const ctx: StageContext = {
    runId: "r1",
    runDir,
    config: parseConfig({ sources: ["hn"] }),
    dryRun,
    log: (m) => lines.push(m),
  };
  return { ctx, runDir, lines };
}

function deps(sources: Source[], extra: Partial<SelectDeps> = {}): SelectDeps {
  return {
    sources: () => sources,
    loadExclude: async () => ({ keywords: [], owners: [], keys: [], domains: [] }),
    now: () => NOW,
    ...extra,
  };
}

describe("collect", () => {
  it("1 つのソースが失敗しても、ほかの候補で続ける (警告を残す)", async () => {
    const t = await setup();
    const stage = createCollectStage(
      deps([source("rss", new Error("HTTP 500")), source("hn", [cand("a", 1)])]),
    );
    await stage.run(t.ctx);
    const saved = JSON.parse(await readFile(join(t.runDir, "candidates.json"), "utf8"));
    expect(saved).toHaveLength(1);
    expect(t.lines.join("\n")).toContain("ソース rss が失敗しました: HTTP 500");
  });

  it("すべて失敗したらエラー", async () => {
    const t = await setup();
    const stage = createCollectStage(deps([source("rss", new Error("x"))]));
    await expect(stage.run(t.ctx)).rejects.toThrow("候補をひとつも集められませんでした");
  });
});

describe("select", () => {
  async function collected(t: Awaited<ReturnType<typeof setup>>, cands: Candidate[]) {
    await createCollectStage(deps([source("github-search", cands)])).run(t.ctx);
  }

  it("1 つのソースが失敗しても、ほかの候補で題材を選べる", async () => {
    const t = await setup();
    const sources = [source("rss", new Error("down")), source("github-search", [cand("a", 5)])];
    await createCollectStage(deps(sources)).run(t.ctx);
    await createSelectStage(deps(sources, { update: async () => {} })).run(t.ctx);
    const topic = JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8"));
    expect(topic).toMatchObject({ key: "github:o/a", excerpt: "本文 o/a" });
  });

  it("選んだ題材を selected として記録する", async () => {
    const t = await setup();
    await collected(t, [cand("a", 5)]);
    const data: StateData = { history: [], snapshots: [] };
    const update = vi.fn(async (mutate: (d: StateData) => void) => mutate(data));
    await createSelectStage(deps([source("github-search", [])], { update })).run(t.ctx);
    expect(data.history).toEqual([
      { key: "github:o/a", status: "selected", date: "2026-06-30", runId: "r1" },
    ]);
  });

  it("dry-run では state に書かないが、topic.json は書く", async () => {
    const t = await setup(true);
    await collected(t, [cand("a", 5)]);
    const update = vi.fn(async () => {});
    await createSelectStage(deps([source("github-search", [])], { update })).run(t.ctx);
    expect(update).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/a");
  });

  it("履歴にある題材は選ばない", async () => {
    const t = await setup();
    await collected(t, [cand("a", 500), cand("b", 1)]);
    const readHistory = async () => [
      { key: "github:o/a", status: "published" as const, date: "2026-06-01", runId: "old" },
    ];
    await createSelectStage(
      deps([source("github-search", [])], { readHistory, update: async () => {} }),
    ).run(t.ctx);
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/b");
  });

  it("dry-run でなく、書き込み先がなければエラー", async () => {
    const t = await setup();
    await collected(t, [cand("a", 5)]);
    await expect(createSelectStage(deps([source("github-search", [])])).run(t.ctx)).rejects.toThrow(
      "記録できません",
    );
  });
  it("実行の ID を題材から決めるとき、その ID で記録し、同じ日の selected は除外に使わない", async () => {
    const t = await setup();
    t.ctx.runId = "20260630"; // 題材が決まる前の仮の ID (日付だけ)
    await collected(t, [cand("a", 500), cand("b", 1)]);
    const data: StateData = {
      history: [
        // 同じ日の前の実行が選んだもの。やり直しでも同じ題材になる
        { key: "github:o/a", status: "selected", date: "2026-06-30", runId: "20260630-aaaa1111" },
      ],
      snapshots: [],
    };
    const readHistory = async () => data.history;
    const update = async (mutate: (d: StateData) => void) => mutate(data);
    await createSelectStage(
      deps([source("github-search", [])], {
        readHistory,
        update,
        runIdFor: (key) => `20260630-for-${key.length}`,
      }),
    ).run(t.ctx);
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/a");
    expect(data.history.map((e) => e.runId)).toContain("20260630-for-10");
  });

  it("実行の ID を題材から決めるときも、投稿済みの題材は選ばない", async () => {
    const t = await setup();
    t.ctx.runId = "20260630";
    await collected(t, [cand("a", 500), cand("b", 1)]);
    const readHistory = async () => [
      {
        key: "github:o/a",
        status: "published" as const,
        date: "2026-06-30",
        runId: "20260630-aaaa1111",
      },
    ];
    await createSelectStage(
      deps([source("github-search", [])], {
        readHistory,
        update: async () => {},
        runIdFor: () => "x",
      }),
    ).run(t.ctx);
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe("github:o/b");
  });

  describe("手元のメモ", () => {
    const memoCandidate: Candidate = {
      key: "https://memo.example/post",
      kind: "article",
      sourceId: "rss",
      title: "公開の題",
      url: "https://memo.example/post",
      publishedAt: "2026-06-29T00:00:00Z",
    };

    it("メモの候補は candidates.json に書かず、選ばれたら使った印を付ける", async () => {
      const t = await setup();
      await collected(t, [cand("a", 5)]);
      const markUsed = vi.fn(async () => {});
      const chooser = {
        id: "m",
        choose: async () => ({ key: memoCandidate.key, reason: "面白い" }),
      };
      const stage = createSelectStage(
        deps([source("rss", [])], {
          update: async () => {},
          chooser,
          inbox: async () => ({ candidates: [memoCandidate], markUsed }),
        }),
      );
      await stage.run(t.ctx);
      expect(await readFile(join(t.runDir, "candidates.json"), "utf8")).not.toContain(
        "memo.example",
      );
      const topic = JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8"));
      expect(topic.url).toBe("https://memo.example/post");
      expect(markUsed).toHaveBeenCalledWith("https://memo.example/post", "2026-06-30");
    });

    it("dry-run では使った印を付けない", async () => {
      const t = await setup(true);
      await collected(t, [cand("a", 5)]);
      const markUsed = vi.fn(async () => {});
      await createSelectStage(
        deps([source("rss", [])], { inbox: async () => ({ candidates: [], markUsed }) }),
      ).run(t.ctx);
      expect(markUsed).not.toHaveBeenCalled();
    });

    it("メモの候補を読めなくても、ニュースだけで続ける (警告にメモの内容は出ない)", async () => {
      const t = await setup();
      await collected(t, [cand("a", 5)]);
      await createSelectStage(
        deps([source("rss", [])], {
          update: async () => {},
          inbox: async () => {
            throw new Error("待ち行列を復号できません");
          },
        }),
      ).run(t.ctx);
      expect(t.lines.join("\n")).toContain("ニュースだけで続けます");
      expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe(
        "github:o/a",
      );
    });
  });
});

describe("select (メモで題材を指定)", () => {
  const MEMO_BODY = "メモの本文だけに書いてある文";

  async function vaultWith(name: string, text: string) {
    const dir = await mkdtemp(join(tmpdir(), "vf-pin-"));
    await mkdir(join(dir, "Inbox"));
    await writeFile(join(dir, "Inbox", name), text);
    return join(dir, "Inbox");
  }

  function publicPage(html: string): Response {
    return new Response(html);
  }

  it("選ぶ段を飛ばし、LLM は呼ばず、メモの URL の題材で topic を作る", async () => {
    const t = await setup();
    await createCollectStage(deps([source("github-search", [cand("a", 500)])])).run(t.ctx);
    const dir = await vaultWith(
      "pin.md",
      `# ひみつの題\n${MEMO_BODY}\nhttps://memo.example/post\n`,
    );
    const fetch = vi.fn(async () =>
      publicPage(
        `<html><head><title>公開の題</title><meta name="description" content="公開の説明"></head></html>`,
      ),
    ) as unknown as typeof globalThis.fetch;
    const choose = vi.fn(async () => ({ key: "github:o/a", reason: "使わない" }));
    await createSelectStage(
      deps([source("rss", [])], {
        update: async () => {},
        chooser: { id: "m", choose },
        inboxFixed: true,
        inbox: () =>
          loadVaultInboxCandidates({
            dir,
            note: "pin.md",
            fetch,
            maxCandidates: 10,
            warn: () => {},
          }),
      }),
    ).run(t.ctx);
    expect(choose).not.toHaveBeenCalled();
    const topic = JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8"));
    expect(topic).toMatchObject({ key: "https://memo.example/post", reason: "メモで指定" });
    expect(JSON.stringify(topic)).not.toContain(MEMO_BODY);
    expect(JSON.stringify(topic)).not.toContain("ひみつ");
  });

  it("選ぶ段で LLM に渡る候補に、メモの本文と題は入らない (URL と公開の情報だけ)", async () => {
    const t = await setup();
    await createCollectStage(deps([source("github-search", [cand("a", 500)])])).run(t.ctx);
    const dir = await vaultWith(
      "memo.md",
      `# ひみつの題\n${MEMO_BODY}\nhttps://memo.example/post\n`,
    );
    const fetch = (async () =>
      publicPage(
        `<html><head><title>公開の題</title></head></html>`,
      )) as unknown as typeof globalThis.fetch;
    const seen: unknown[] = [];
    const chooser = {
      id: "m",
      choose: async (input: unknown) => {
        seen.push(input);
        return { key: "https://memo.example/post", reason: "面白い" };
      },
    };
    await createSelectStage(
      deps([source("rss", [])], {
        update: async () => {},
        chooser,
        inbox: () => loadVaultInboxCandidates({ dir, fetch, maxCandidates: 10, warn: () => {} }),
      }),
    ).run(t.ctx);
    const llmInput = JSON.stringify(seen);
    expect(llmInput).toContain("https://memo.example/post");
    expect(llmInput).not.toContain(MEMO_BODY);
    expect(llmInput).not.toContain("ひみつ");
    expect(JSON.parse(await readFile(join(t.runDir, "topic.json"), "utf8")).key).toBe(
      "https://memo.example/post",
    );
  });

  it("候補を取れなければ、ニュースへ戻らずに失敗する", async () => {
    const t = await setup();
    await createCollectStage(deps([source("github-search", [cand("a", 500)])])).run(t.ctx);
    await expect(
      createSelectStage(
        deps([source("github-search", [cand("a", 500)])], {
          update: async () => {},
          inboxFixed: true,
          inbox: async () => ({ candidates: [], markUsed: async () => {} }),
        }),
      ).run(t.ctx),
    ).rejects.toThrow("公開の情報を取れませんでした");
  });

  it("メモの読み込みに失敗したら、ニュースに戻らず失敗する", async () => {
    const t = await setup();
    await createCollectStage(deps([source("github-search", [cand("a", 500)])])).run(t.ctx);
    await expect(
      createSelectStage(
        deps([source("github-search", [cand("a", 500)])], {
          update: async () => {},
          inboxFixed: true,
          inbox: async () => {
            throw new Error("指定のメモが Inbox になく、URL もないので、題材にできません");
          },
        }),
      ).run(t.ctx),
    ).rejects.toThrow("題材にできません");
  });
});
