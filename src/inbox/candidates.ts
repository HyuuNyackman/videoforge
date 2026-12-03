import { Candidate } from "../core/index.js";
import { githubRepoKey, keyForUrl } from "../sources/keys.js";
import { plainText } from "../sources/text.js";
import { USER_AGENT } from "../version.js";
import { markUsed as markUsedItems, unusedItems, type InboxStore } from "./queue.js";

const REQUEST_TIMEOUT_MS = 10_000;
/** ページの先頭から読むバイト数の上限 (`<title>` は先頭にある) */
const PAGE_READ_BYTES = 256 * 1024;

/** 手元のメモから作った候補と、選ばれたときに「使った」にする関数。 */
export interface InboxCandidates {
  candidates: Candidate[];
  /** 選ばれた題材のキーに対応するメモを使った印にする。対応するメモがなければ何もしない */
  markUsed(key: string, today: string): Promise<void>;
}

export interface InboxCandidateOptions {
  store: Pick<InboxStore, "read" | "update">;
  fetch: typeof fetch;
  /** GitHub の API に付ける読み取りのトークン (なくてもよい) */
  githubToken?: string | undefined;
  /** 1 回に候補にする URL の数の上限 (足した順に) */
  maxCandidates: number;
  /** 警告。メモの題・URL は渡さない (数だけ) */
  warn: (message: string) => void;
  signal?: AbortSignal | undefined;
}

function signalFor(options: InboxCandidateOptions): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
}

/** GitHub の API の公開の情報 (説明・星・言語) だけで、候補にする。 */
async function githubCandidate(
  slug: string,
  options: InboxCandidateOptions,
): Promise<Candidate | undefined> {
  const response = await options.fetch(`https://api.github.com/repos/${slug}`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": USER_AGENT,
      "x-github-api-version": "2022-11-28",
      ...(options.githubToken ? { authorization: `Bearer ${options.githubToken}` } : {}),
    },
    signal: signalFor(options),
  });
  if (!response.ok) return undefined;
  const repo = (await response.json()) as {
    full_name?: unknown;
    html_url?: unknown;
    description?: unknown;
    stargazers_count?: unknown;
    language?: unknown;
  };
  if (typeof repo.full_name !== "string" || typeof repo.html_url !== "string") return undefined;
  const parsed = Candidate.safeParse({
    key: `github:${repo.full_name}`.toLowerCase(),
    kind: "repo",
    sourceId: "github-search",
    title: repo.full_name,
    url: repo.html_url,
    ...(typeof repo.description === "string" && repo.description
      ? { description: plainText(repo.description) }
      : {}),
    ...(typeof repo.stargazers_count === "number" ? { stars: repo.stargazers_count } : {}),
    ...(typeof repo.language === "string" ? { language: repo.language } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

/** ページの先頭から、公開の `<title>` と説明 (meta description) だけを読む。 */
async function pageCandidate(
  url: string,
  options: InboxCandidateOptions,
): Promise<Candidate | undefined> {
  const response = await options.fetch(url, {
    headers: { accept: "text/html", "user-agent": USER_AGENT },
    signal: signalFor(options),
  });
  if (!response.ok || !response.body) return undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < PAGE_READ_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const html = new TextDecoder().decode(Buffer.concat(chunks));
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const description =
    /<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']*)["']/i.exec(
      html,
    )?.[1];
  const text = title ? plainText(title, 200) : "";
  if (!text) return undefined;
  const keyed = keyForUrl(url, "article");
  const parsed = Candidate.safeParse({
    key: keyed.key,
    kind: keyed.kind,
    sourceId: "rss",
    title: text,
    url,
    ...(description ? { description: plainText(description) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

/**
 * 待ち行列の「まだ使っていない」メモから、題材の候補を作る。
 * 候補の題・説明は、URL 先の公開の情報だけ (メモの題・本文は使わない)。
 * 公開の情報を取れなかった URL は、飛ばす (警告には数だけ出す)。
 */
export async function loadInboxCandidates(
  options: InboxCandidateOptions,
): Promise<InboxCandidates> {
  const queue = await options.store.read();
  const pairs = unusedItems(queue)
    .flatMap((item) => item.urls.map((url) => ({ id: item.id, url })))
    .slice(0, options.maxCandidates);

  const candidates: Candidate[] = [];
  const idsByKey = new Map<string, Set<string>>();
  let failed = 0;
  const results = await Promise.all(
    pairs.map(async ({ id, url }) => {
      try {
        const slug = githubRepoKey(url)?.slice("github:".length);
        const candidate = slug
          ? await githubCandidate(slug, options)
          : await pageCandidate(url, options);
        return { id, candidate };
      } catch {
        return { id, candidate: undefined };
      }
    }),
  );
  for (const { id, candidate } of results) {
    if (!candidate) {
      failed += 1;
      continue;
    }
    const ids = idsByKey.get(candidate.key) ?? new Set<string>();
    ids.add(id);
    idsByKey.set(candidate.key, ids);
    if (!candidates.some((c) => c.key === candidate.key)) candidates.push(candidate);
  }
  if (failed > 0) {
    options.warn(`メモの URL ${failed} 件の公開の情報を取れなかったので、飛ばしました`);
  }

  return {
    candidates,
    async markUsed(key, today) {
      const ids = idsByKey.get(key);
      if (!ids) return;
      await options.store.update((q) => {
        const wanted = [...ids];
        // 同じメモの別の URL も、二度は選ばない
        for (const item of q.items) {
          if (item.urls.some((u) => candidateKeyOf(u) === key)) wanted.push(item.id);
        }
        return markUsedItems(q, wanted, key, today) > 0;
      });
    },
  };
}

function candidateKeyOf(url: string): string {
  return keyForUrl(url, "article").key;
}
