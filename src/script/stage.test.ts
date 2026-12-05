import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseConfig } from "../core/config.js";
import { readManifest } from "../core/manifest.js";
import { runStages } from "../core/runner.js";
import { PronunciationReport } from "../speech/dictionary/index.js";
import { Script } from "../core/script-schema.js";
import { ARTICLE_BODY_FILE, createScriptStage } from "./stage.js";
import {
  happyReplies,
  stagedClient,
  stagedFacts,
  stagedOutline,
  stagedScript,
  topic,
} from "./testing.js";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "vf-script-"));
  const runDir = join(dir, "run");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(runDir);
  await writeFile(join(runDir, "topic.json"), JSON.stringify(topic));
  const dictionaryPath = join(dir, "dict.json");
  await writeFile(dictionaryPath, JSON.stringify({ version: 1, entries: [] }));
  const config = parseConfig({ sources: ["rss"], script: { minMaterialChars: 0 } });
  return { runDir, dictionaryPath, config };
}

describe("createScriptStage", () => {
  it("dry-run ではキーなしで fixture を返し、台本と段階の出力のファイルを書く", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const stage = createScriptStage({ env: {}, dictionaryPath });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: true, log: () => {} },
    });
    const script = Script.parse(JSON.parse(await readFile(join(runDir, "script.json"), "utf8")));
    expect(script.topicKey).toBe(topic.key);
    const report = PronunciationReport.parse(
      JSON.parse(await readFile(join(runDir, "pronunciation-report.json"), "utf8")),
    );
    expect(report.proposals).toEqual([{ surface: "Zod", reading: "ゾッド" }]);
    const check = JSON.parse(await readFile(join(runDir, "script.check.json"), "utf8"));
    expect(check).toMatchObject({ ok: true, client: "fixture" });
    for (const name of [
      "script.facts.json",
      "script.outline.json",
      "script.draft.json",
      "script.review.json",
    ]) {
      expect(JSON.parse(await readFile(join(runDir, name), "utf8"))).toEqual({
        skipped: "dry-run",
      });
    }
  });

  it("本番の実行ではクライアントを使い、辞書にない語を報告に書く", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const script = stagedScript(topic.key);
    script.sections[1]!.lines[0]!.text = "Vite の話もします。";
    const client = stagedClient("gemini", {
      ...happyReplies(topic.key),
      script: [JSON.stringify(script)],
      review: [JSON.stringify({ findings: [], script })],
    });
    const stage = createScriptStage({ env: {}, dictionaryPath, clients: [client] });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
    });
    const report = JSON.parse(await readFile(join(runDir, "pronunciation-report.json"), "utf8"));
    expect(report.unregistered).toContainEqual({ surface: "Vite", count: 1 });
    // 段階ごとの出力が、実行のディレクトリに残る
    const read = async (name: string) => JSON.parse(await readFile(join(runDir, name), "utf8"));
    expect(await read("script.facts.json")).toEqual(stagedFacts);
    expect(await read("script.outline.json")).toEqual(stagedOutline);
    expect(Script.parse(await read("script.draft.json")).sections).toHaveLength(6);
    expect(await read("script.review.json")).toMatchObject({ findings: [], applied: true });
    expect(await read("script.check.json")).toMatchObject({
      stageAttempts: { facts: 1, outline: 1, write: 1, review: 1 },
      attempts: 4,
      promptVersion: "script-14",
    });
  });

  it("材料が少ない題材は、LLM を呼ばずに止める", async () => {
    const { runDir, dictionaryPath } = await setup();
    const config = parseConfig({ sources: ["rss"], script: { minMaterialChars: 100_000 } });
    const client = stagedClient("gemini", happyReplies(topic.key));
    const stage = createScriptStage({ env: {}, dictionaryPath, clients: [client] });
    await expect(
      runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow("材料が少なすぎます");
    expect(client.calls).toBe(0);
  });

  it("書いたモデルと、呼んだ回数、Claude のトークン数を manifest に残す", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const replies = Object.values(happyReplies(topic.key)).map((r) => r[0]!);
    // Gemini の 2 つは 503 と 400 で落ち、最後の Claude が 4 つの段階 (事実・構成・台本・見直し) を書く
    let gemini = 0;
    const fetch = async (url: string) => {
      gemini++;
      void url;
      return new Response("{}", { status: gemini === 1 ? 503 : 400 });
    };
    let claude = 0;
    const claudeFetch = async () => {
      const text = replies[claude++]!;
      return new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [{ type: "text", text }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1000, output_tokens: 200 },
        }),
        { headers: { "content-type": "application/json" } },
      );
    };
    const stage = createScriptStage({
      env: { GEMINI_API_KEY: "k", ANTHROPIC_API_KEY: "a" },
      dictionaryPath,
      fetch,
      claudeFetch,
    });
    await runStages({
      stages: [stage],
      to: "script",
      ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
    });
    // 事実: Gemini の 2 つが 1 回ずつ落ちて Haiku。構成・見直しは、落ちた Gemini を後ろに回した順で Haiku。
    // 台本を書く段は、頭の良い Sonnet が先に呼ばれる
    const record = (await readManifest(runDir))?.stages.script;
    expect(record?.llm).toEqual({
      model: "claude-haiku-5-5",
      models: ["claude-haiku-5-5", "claude-sonnet-5-5"],
      tokens: { input: 4000, output: 800 },
      schemaForm: "schema",
      calls: 6,
    });
    expect(gemini).toBe(2);
  });

  it("キーがなければ、本番の実行は分かる言葉で失敗する", async () => {
    const { runDir, dictionaryPath, config } = await setup();
    const stage = createScriptStage({ env: {}, dictionaryPath });
    await expect(
      runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: false, log: () => {} },
      }),
    ).rejects.toThrow(/GEMINI_API_KEY か ANTHROPIC_API_KEY/);
  });

  describe("記事の本文", () => {
    const SECRET = "本文だけに出てくる、ふしぎな固有の言い回し";
    const qiita = { ...topic, url: "https://qiita.com/u/items/0123abcd", sourceId: "rss" };

    async function runWith(articleFetch: typeof fetch, picked: typeof qiita = qiita) {
      const { runDir, dictionaryPath, config } = await setup();
      await writeFile(join(runDir, "topic.json"), JSON.stringify(picked));
      const client = stagedClient("gemini", happyReplies(topic.key));
      const logs: string[] = [];
      const stage = createScriptStage({
        env: {},
        dictionaryPath,
        clients: [client],
        articleFetch,
      });
      await runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: false, log: (m) => logs.push(m) },
      });
      return { runDir, client, logs };
    }

    it("Qiita の題材では本文を取って台本の材料に入れ、本文のファイルは段階の終わりに消す", async () => {
      const api = vi.fn(async () => new Response(JSON.stringify({ body: SECRET })));
      const { runDir, client, logs } = await runWith(api as unknown as typeof fetch);
      expect(api).toHaveBeenCalledTimes(1);
      expect(client.seen[0]!.prompt).toContain(SECRET);
      // 本文は topic.json にも、ログにも、台本の検査の記録にも入らない。長さと成否だけ
      expect(await readFile(join(runDir, "topic.json"), "utf8")).not.toContain(SECRET);
      expect(logs.join("\n")).not.toContain(SECRET);
      expect(logs.join("\n")).toContain(`記事の本文を取りました (${[...SECRET].length} 文字)`);
      const check = await readFile(join(runDir, "script.check.json"), "utf8");
      expect(check).not.toContain(SECRET);
      expect(JSON.parse(check).articleBody).toEqual({ fetched: true, chars: [...SECRET].length });
      await expect(access(join(runDir, ARTICLE_BODY_FILE))).rejects.toThrow();
    });

    it("取れなかったときは警告を出し、要約のままで続ける", async () => {
      const api = vi.fn(async () => new Response("", { status: 500 }));
      const { runDir, client, logs } = await runWith(api as unknown as typeof fetch);
      expect(
        logs.some((m) => m.includes("警告: 記事の本文を取れなかった") && m.includes("HTTP 500")),
      ).toBe(true);
      expect(client.seen[0]!.prompt).not.toContain("[article]");
      expect(
        JSON.parse(await readFile(join(runDir, "script.check.json"), "utf8")).articleBody,
      ).toEqual({
        fetched: false,
      });
      expect(
        Script.parse(JSON.parse(await readFile(join(runDir, "script.json"), "utf8"))),
      ).toBeTruthy();
    });

    it("上限を超えた本文は、段落の境目で切って使い、切ったことと元の文字数だけを残す", async () => {
      const long = Array.from({ length: 800 }, (_, i) => `${SECRET}${i}`).join("\n\n");
      const api = async () => new Response(JSON.stringify({ body: long }));
      const { runDir, client, logs } = await runWith(api as unknown as typeof fetch);
      const prompt = client.seen[0]!.prompt;
      expect(prompt).toContain("[article]");
      expect(prompt).toContain(SECRET);
      expect(prompt).not.toContain(`${SECRET}799`);
      expect(
        logs.some((m) => m.includes("先頭の") && m.includes(`元は ${[...long].length} 文字`)),
      ).toBe(true);
      const check = JSON.parse(await readFile(join(runDir, "script.check.json"), "utf8"));
      expect(check.articleBody).toMatchObject({
        fetched: true,
        truncated: true,
        originalChars: [...long].length,
      });
      expect(JSON.stringify(check)).not.toContain(SECRET);
    });

    describe("記事のページ", () => {
      const page = { ...topic, url: "https://memo.example.com/private/post", sourceId: "rss" };
      const pageFetch = (robots: string) =>
        vi.fn(async (input: string | URL | Request) => {
          if (String(input).endsWith("/robots.txt")) return new Response(robots);
          return new Response(
            `<html><body><article><h1>題</h1><p>${SECRET}</p>${"<p>続きの段落です。</p>".repeat(20)}</article></body></html>`,
            { headers: { "content-type": "text/html" } },
          );
        });

      it("決まりを満たすページは、本文を取って材料に入れる", async () => {
        const api = pageFetch("User-agent: *\nAllow: /");
        const { client } = await runWith(api as unknown as typeof fetch, page);
        expect(api).toHaveBeenCalledTimes(2);
        expect(client.seen[0]!.prompt).toContain(SECRET);
      });

      it("決まりで取らないときは、決まりの名前だけをログに出し、URL は出さない", async () => {
        const api = pageFetch("User-agent: *\nContent-Signal: ai-input=no");
        const { runDir, client, logs } = await runWith(api as unknown as typeof fetch, page);
        expect(api).toHaveBeenCalledTimes(1);
        expect(client.seen[0]!.prompt).not.toContain("[article]");
        expect(logs.some((m) => m.includes("決まり (content-signal)"))).toBe(true);
        expect(logs.join("\n")).not.toContain("memo.example.com");
        expect(
          JSON.parse(await readFile(join(runDir, "script.check.json"), "utf8")).articleBody,
        ).toEqual({ fetched: false, skippedBy: "content-signal" });
      });

      it("取れなかったときも、ログに URL を出さない", async () => {
        const api = vi.fn(async () => {
          throw new Error("https://memo.example.com/private/post に届かない");
        });
        const { logs } = await runWith(api as unknown as typeof fetch, page);
        expect(logs.join("\n")).not.toContain("memo.example.com");
      });
    });

    it("dry-run では本文を取りに行かない", async () => {
      const { runDir, dictionaryPath, config } = await setup();
      await writeFile(join(runDir, "topic.json"), JSON.stringify(qiita));
      const api = vi.fn();
      const stage = createScriptStage({ env: {}, dictionaryPath, articleFetch: api as never });
      await runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: true, log: () => {} },
      });
      expect(api).not.toHaveBeenCalled();
    });
  });

  describe("手元のメモの本文 (--inbox-body)", () => {
    const MEMO = "メモの本文だけにある、試した記録です。";

    async function runMemo(client: ReturnType<typeof stagedClient>, memoBody = async () => MEMO) {
      const { runDir, dictionaryPath, config } = await setup();
      const lines: string[] = [];
      const stage = createScriptStage({
        env: {},
        dictionaryPath,
        clients: [client],
        memoBody,
      });
      const run = () =>
        runStages({
          stages: [stage],
          to: "script",
          ctx: { runId: "r", runDir, config, dryRun: false, log: (m) => lines.push(m) },
        });
      return { runDir, lines, run };
    }

    async function allFiles(runDir: string): Promise<string> {
      const { readdir } = await import("node:fs/promises");
      const names = await readdir(runDir);
      const texts = await Promise.all(names.map((n) => readFile(join(runDir, n), "utf8")));
      return texts.join("\n");
    }

    it("claude-code のクライアントにだけ本文を渡し、ログと実行のファイルに本文を残さない", async () => {
      const facts = {
        facts: [
          ...stagedFacts.facts,
          { id: "f4", text: `メモ: ${MEMO}`, source: "memo", evidence: "メモ" },
        ],
      };
      const client = stagedClient("claude-code", {
        ...happyReplies(topic.key),
        facts: [JSON.stringify(facts)],
      });
      const { runDir, lines, run } = await runMemo(client);
      await run();
      expect(client.seen[0]!.prompt).toContain(MEMO);
      expect(client.seen[0]!.prompt).toContain("[memo]");
      expect(lines.join("\n")).not.toContain(MEMO);
      const files = await allFiles(runDir);
      expect(files).not.toContain(MEMO);
      // メモを元にした事実は、事実の一覧の記録に入れない
      expect(JSON.parse(await readFile(join(runDir, "script.facts.json"), "utf8"))).toEqual(
        stagedFacts,
      );
    });

    it("claude-code 以外のクライアントでは、API を呼ぶ前に断る", async () => {
      const client = stagedClient("gemini", happyReplies(topic.key));
      const { run } = await runMemo(client);
      await expect(run()).rejects.toThrow("claude-code 以外");
      expect(client.calls).toBe(0);
    });

    it("メモが読めなければ、本文なしで続ける", async () => {
      const client = stagedClient("gemini", happyReplies(topic.key));
      const { lines, run } = await runMemo(client, async () => undefined as never);
      await run();
      expect(client.seen[0]!.prompt).not.toContain("[memo]");
      expect(lines.join("\n")).toContain("読めなかった");
    });

    it("dry-run では本文を読まない", async () => {
      const { runDir, dictionaryPath, config } = await setup();
      const memoBody = vi.fn(async () => MEMO);
      const stage = createScriptStage({ env: {}, dictionaryPath, memoBody });
      await runStages({
        stages: [stage],
        to: "script",
        ctx: { runId: "r", runDir, config, dryRun: true, log: () => {} },
      });
      expect(memoBody).not.toHaveBeenCalled();
    });
  });
});
