import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Candidate } from "../core/index.js";
import type { RepoFacts } from "../sources/index.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `config/vet.json`: 星の水増しや不正なソフトの配布が疑われるリポジトリの足切り。
 * 値はここで変える。規則を足すときは `OFFLINE_RULES` か `FACT_RULES` に足す。
 */
export const VetConfig = z.strictObject({
  /** 事実 (users API と README) を取る候補の上限。点数の上位から数える */
  maxChecked: z.number().int().positive().default(20),
  /** この日数以内に作られたリポジトリを「新しい」とみなす */
  youngRepoDays: z.number().positive().default(30),
  /** 新しいリポジトリの 1 日あたりの星がこれを超えたら外す */
  maxStarsPerDay: z.number().positive().default(300),
  /** 作者のアカウントがこの日数より新しければ外す */
  minAuthorAgeDays: z.number().nonnegative().default(90),
  /** README の文字数 (画像・タグを除く) がこれより少なければ外す */
  minReadmeChars: z.number().int().nonnegative().default(300),
  /** README の中で、配布物やダウンロードに誘導するとみなす正規表現 (大文字小文字を区別しない) */
  downloadPatterns: z
    .array(
      z.string().refine(
        (p) => {
          try {
            new RegExp(p, "i");
            return true;
          } catch {
            return false;
          }
        },
        { message: "正規表現として正しくありません" },
      ),
    )
    .default([]),
  /** 題・説明・README にあれば外す語 (大文字小文字を区別しない。英数字の語は単語の境界で比べる) */
  terms: z.array(z.string().min(1)).default([]),
  /**
   * 題・説明・README にあれば外す語 (照合は `terms` と同じ)。声の利用規約に合わせて、
   * 政治・宗教・特定の思想や団体の主張に関わる題材と、技術の規制のニュース (AI の法規制など) を外す。
   * 分散システムの leader election のような技術の語を巻き込まないよう、
   * `election` 単独は入れず、政治の意味が定まる語に絞って書く。
   */
  policyTerms: z.array(z.string().min(1)).default([]),
});
export type VetConfig = z.infer<typeof VetConfig>;

export function parseVetConfig(raw: unknown): VetConfig {
  return VetConfig.parse(raw);
}

export async function loadVetConfig(path: string): Promise<VetConfig> {
  return parseVetConfig(JSON.parse(await readFile(path, "utf8")));
}

/** 規則に渡すもの。`facts` は事実を取ったあとの規則にだけ入る。 */
interface Subject {
  candidate: Candidate;
  config: VetConfig;
  now: Date;
}
interface FactSubject extends Subject {
  facts: RepoFacts;
}

/** 当たったときは理由 (短い id) を返す。当たらなければ undefined。 */
type OfflineRule = (s: Subject) => string | undefined;
type FactRule = (s: FactSubject) => string | undefined;

function daysSince(iso: string | undefined, now: Date): number | undefined {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? undefined : (now.getTime() - ms) / DAY_MS;
}

/** 語が文面にあるか。英数字だけの語は、前後が英数字でないときだけ当てる。 */
export function findTerm(text: string, terms: readonly string[]): string | undefined {
  const lower = text.toLowerCase();
  for (const term of terms) {
    const t = term.toLowerCase();
    if (/^[a-z0-9 ]+$/.test(t)) {
      const escaped = t.replace(/ /g, "\\s+");
      if (new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(lower)) return term;
    } else if (lower.includes(t)) {
      return term;
    }
  }
  return undefined;
}

/** README の画像・HTML のタグ・空白を除いた文字数。 */
function readmeLength(readme: string): number {
  return [
    ...readme
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, ""),
  ].length;
}

/** API を呼ばずに判る規則 (候補の情報だけ)。 */
export const OFFLINE_RULES: readonly OfflineRule[] = [
  ({ candidate, config, now }) => {
    const age = daysSince(candidate.publishedAt, now);
    if (age === undefined || candidate.stars === undefined || age > config.youngRepoDays) return;
    const perDay = candidate.stars / Math.max(1, age);
    return perDay > config.maxStarsPerDay ? `star-surge:${Math.round(perDay)}/day` : undefined;
  },
  ({ candidate, config }) => {
    const term = findTerm(`${candidate.title}\n${candidate.description ?? ""}`, config.terms);
    return term ? `term:${term}` : undefined;
  },
  ({ candidate, config }) => {
    const term = findTerm(`${candidate.title}\n${candidate.description ?? ""}`, config.policyTerms);
    return term ? `policy:${term}` : undefined;
  },
];

/** users API と README を取ってから判る規則。 */
export const FACT_RULES: readonly FactRule[] = [
  ({ facts, config, now }) => {
    const age = daysSince(facts.authorCreatedAt, now);
    if (age === undefined) return "author-unknown";
    return age < config.minAuthorAgeDays ? `new-author:${Math.floor(age)}d` : undefined;
  },
  ({ facts, config }) =>
    facts.readme === undefined || readmeLength(facts.readme) < config.minReadmeChars
      ? "thin-readme"
      : undefined,
  ({ facts, config }) => {
    const readme = facts.readme ?? "";
    for (const pattern of config.downloadPatterns) {
      if (new RegExp(pattern, "i").test(readme)) return "download-link";
    }
    return undefined;
  },
  ({ facts, config }) => {
    const term = findTerm(facts.readme ?? "", config.terms);
    return term ? `term-in-readme:${term}` : undefined;
  },
  ({ facts, config }) => {
    const term = findTerm(facts.readme ?? "", config.policyTerms);
    return term ? `policy-in-readme:${term}` : undefined;
  },
];

export interface VetOptions {
  config: VetConfig;
  /** `github:` のキーから事実を取る。なければ、API を呼ぶ規則は使わない */
  loadFacts?: ((key: string) => Promise<RepoFacts>) | undefined;
}

function isRepo(candidate: Candidate): boolean {
  return candidate.key.startsWith("github:");
}

/**
 * 候補 (点数の高い順) を足切りにかけ、通ったものを同じ順で返す。
 * `want` 件が通ったら、残りは見ない。API を呼ぶのは、`maxChecked` 件まで。
 * リポジトリ以外 (記事など) は、題と説明の語だけを見る。
 */
export async function vetCandidates(
  ranked: readonly Candidate[],
  options: VetOptions,
  context: { now: Date; want: number; log?: ((message: string) => void) | undefined },
): Promise<Candidate[]> {
  const { config, loadFacts } = options;
  const log = context.log ?? (() => {});
  const passed: Candidate[] = [];
  const reasons = new Map<string, number>();
  let checked = 0;
  let dropped = 0;
  const drop = (candidate: Candidate, reason: string) => {
    dropped += 1;
    const name = reason.split(":")[0]!;
    reasons.set(name, (reasons.get(name) ?? 0) + 1);
    log(`足切り: ${candidate.key} を外しました (${reason})`);
  };

  for (const candidate of ranked) {
    if (passed.length >= context.want) break;
    const subject = { candidate, config, now: context.now };
    const offline = OFFLINE_RULES.map((rule) => rule(subject)).find((r) => r !== undefined);
    if (offline) {
      drop(candidate, offline);
      continue;
    }
    if (isRepo(candidate) && loadFacts) {
      if (checked >= config.maxChecked) break;
      checked += 1;
      let facts: RepoFacts;
      try {
        facts = await loadFacts(candidate.key);
      } catch (error) {
        // 確かめられないものは、通さない
        log(
          `警告: ${candidate.key} の情報を取れませんでした: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        drop(candidate, "unverified");
        continue;
      }
      const reason = FACT_RULES.map((rule) => rule({ ...subject, facts })).find(
        (r) => r !== undefined,
      );
      if (reason) {
        drop(candidate, reason);
        continue;
      }
    }
    passed.push(candidate);
  }

  const summary = [...reasons].map(([name, n]) => `${name} ${n} 件`).join("、");
  log(
    `足切り: ${dropped} 件を外し、${passed.length} 件が通りました${summary ? ` (${summary})` : ""}`,
  );
  return passed;
}
