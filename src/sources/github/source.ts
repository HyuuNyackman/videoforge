import { z } from "zod";
import { Candidate, type Materials, type TopicDetail } from "../../core/index.js";
import {
  setSnapshot,
  toDateString,
  type StarsSnapshot,
  type StateStore,
} from "../../state/index.js";
import { githubRepoKey } from "../keys.js";
import { plainText } from "../text.js";
import type { Source, SourceContext } from "../types.js";
import {
  createGithubClient,
  GithubHttpError,
  GithubRateLimitError,
  type GithubClient,
} from "./client.js";
import type { ReadmeCache } from "./facts.js";
import { expandQuery, type GithubConfig } from "./config.js";
import { starsGain } from "./gain.js";

export const GITHUB_SOURCE_ID = "github-search";

const Repo = z.object({
  full_name: z.string(),
  html_url: z.url(),
  description: z.string().nullish(),
  language: z.string().nullish(),
  stargazers_count: z.number().int().nonnegative(),
  created_at: z.string().optional(),
  archived: z.boolean().optional(),
  fork: z.boolean().optional(),
  disabled: z.boolean().optional(),
  license: z.object({ spdx_id: z.string().nullish() }).nullish(),
});
type Repo = z.infer<typeof Repo>;

const Release = z.object({
  tag_name: z.string(),
  name: z.string().nullish(),
  published_at: z.string().nullish(),
  body: z.string().nullish(),
});
const Languages = z.record(z.string(), z.number().nonnegative());
const Contents = z.array(z.object({ name: z.string(), type: z.string() }));

const SearchResponse = z.object({ items: z.array(z.unknown()) });

export interface GithubSourceOptions {
  config: GithubConfig;
  /** 星のスナップショットを読み書く (`state` ブランチ) */
  store: Pick<StateStore, "read" | "update">;
  /** `GITHUB_TOKEN`。なければ未認証 */
  token?: string | undefined;
  now?: () => Date;
  /** 足切りで取った README の入れ物。あれば、本文の取得で README を取り直さない */
  readmeCache?: ReadmeCache;
}

/** `Repo` を `Candidate` にする。壊れた・対象外 (archived・fork) は undefined。 */
export function repoToCandidate(
  raw: unknown,
  gain: (repo: Repo, key: string) => number,
): Candidate | undefined {
  const repo = Repo.safeParse(raw);
  if (!repo.success) return undefined;
  const r = repo.data;
  if (r.archived || r.fork || r.disabled) return undefined;
  const key = githubRepoKey(r.html_url);
  if (!key) return undefined;
  const parsed = Candidate.safeParse({
    key,
    kind: "repo",
    sourceId: GITHUB_SOURCE_ID,
    title: r.full_name,
    url: r.html_url,
    ...(r.description ? { description: plainText(r.description) } : {}),
    ...(r.language ? { language: r.language } : {}),
    stars: r.stargazers_count,
    starsGain: gain(r, key),
    ...(r.created_at && !Number.isNaN(Date.parse(r.created_at))
      ? { publishedAt: new Date(r.created_at).toISOString() }
      : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

export function createGithubSource(options: GithubSourceOptions): Source {
  const { config, store, token } = options;
  const now = options.now ?? (() => new Date());
  const clientFor = (ctx: SourceContext): GithubClient => createGithubClient({ token, ctx });

  return {
    id: GITHUB_SOURCE_ID,

    async fetchCandidates(ctx) {
      const client = clientFor(ctx);
      const today = toDateString(now());

      // 1. 検索。同じリポジトリは 1 つにまとめる
      const repos = new Map<string, unknown>();
      for (const search of config.searches) {
        const body = SearchResponse.parse(
          await client.json("/search/repositories", {
            q: expandQuery(search.query, now()),
            sort: search.sort,
            order: "desc",
            per_page: String(search.perPage),
          }),
        );
        for (const item of body.items) {
          const key = githubRepoKey(String((item as { html_url?: unknown })?.html_url ?? ""));
          if (key && !repos.has(key)) repos.set(key, item);
        }
      }

      // 2. 前の記録 (今日より前で一番新しいもの)
      const state = await store.read();
      const previous = [...state.snapshots].reverse().find((s) => s.date < today);

      // 3. 前の記録にあり、検索から外れたものを取り直す
      if (previous) {
        const missing = Object.keys(previous.stars)
          .filter((key) => !repos.has(key))
          .slice(0, config.backfillLimit);
        let failed = 0;
        for (const key of missing) {
          try {
            repos.set(key, await client.json(`/repos/${key.slice("github:".length)}`));
          } catch (error) {
            if (error instanceof GithubRateLimitError) throw error;
            failed += 1;
          }
        }
        if (failed > 0)
          ctx.warn(`GitHub: 前日の記録のリポジトリを ${failed} 件取り直せませんでした`);
      }

      // 4. 候補にする
      const candidates: Candidate[] = [];
      let skipped = 0;
      for (const raw of repos.values()) {
        const candidate = repoToCandidate(raw, (repo, key) => {
          const before = previous?.stars[key];
          return starsGain({
            stars: repo.stargazers_count,
            previous:
              previous && before !== undefined ? { stars: before, date: previous.date } : undefined,
            today,
            createdAt: repo.created_at,
          });
        });
        if (candidate) candidates.push(candidate);
        else skipped += 1;
      }
      if (skipped > 0) ctx.warn(`GitHub: 対象外・壊れた項目を ${skipped} 件飛ばしました`);
      if (repos.size > 0 && candidates.length === 0) {
        throw new Error("GitHub の検索結果から候補をひとつも作れませんでした");
      }

      // 5. 今日の星の数を残す。失敗しても候補は返す (次の日は近似になる)
      const snapshot: StarsSnapshot = {
        schemaVersion: 1,
        date: today,
        stars: Object.fromEntries(candidates.map((c) => [c.key, c.stars ?? 0])),
      };
      try {
        await store.update((data) => setSnapshot(data, snapshot));
      } catch (error) {
        ctx.warn(`GitHub: 星のスナップショットを保存できませんでした: ${(error as Error).message}`);
      }

      return candidates.sort((a, b) => (b.starsGain ?? 0) - (a.starsGain ?? 0));
    },

    async fetchDetail(candidate, ctx): Promise<TopicDetail> {
      const client = clientFor(ctx);
      const slug = candidate.key.slice("github:".length);
      // 呼び出しは、リポジトリ・リリース・言語・最上位の項目の 4 回と、README (足切りで取っていれば 0 回)。
      // 材料の取得に失敗しても (404 を含む)、あるものだけで台本を作る。上限に達したときだけ投げる。
      const optional = async <T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> => {
        try {
          const parsed = schema.safeParse(await client.json(path));
          return parsed.success ? parsed.data : undefined;
        } catch (error) {
          if (error instanceof GithubRateLimitError) throw error;
          if (!(error instanceof GithubHttpError && error.status === 404)) {
            ctx.warn(`GitHub: ${path} を取れませんでした: ${(error as Error).message}`);
          }
          return undefined;
        }
      };
      const cache = options.readmeCache;
      const [readme, repo, release, languages, contents] = await Promise.all([
        cache?.has(candidate.key)
          ? Promise.resolve(cache.get(candidate.key))
          : client.raw(`/repos/${slug}/readme`),
        optional(`/repos/${slug}`, Repo),
        optional(`/repos/${slug}/releases/latest`, Release),
        optional(`/repos/${slug}/languages`, Languages),
        optional(`/repos/${slug}/contents`, Contents),
      ]);
      const id = repo?.license?.spdx_id;
      const license = id && id !== "NOASSERTION" ? id : undefined;
      const text = readme ? truncate(readme, config.maxReadmeChars) : undefined;

      const materials: Materials = {};
      if (release && release.body?.trim()) {
        materials.latestRelease = {
          tag: release.tag_name,
          ...(release.name ? { name: release.name } : {}),
          ...(release.published_at ? { publishedAt: release.published_at } : {}),
          body: plainText(release.body, config.maxReleaseChars),
        };
      }
      const total = languages ? Object.values(languages).reduce((a, b) => a + b, 0) : 0;
      if (languages && total > 0) {
        materials.languages = Object.entries(languages)
          .sort((a, b) => b[1] - a[1])
          .slice(0, config.maxLanguages)
          .map(([name, bytes]) => ({ name, percent: Math.round((bytes / total) * 1000) / 10 }));
      }
      if (contents && contents.length > 0) {
        materials.topLevelEntries = contents
          .slice(0, config.maxTopLevelEntries)
          .map((entry) => (entry.type === "dir" ? `${entry.name}/` : entry.name));
      }
      return {
        excerpt: text || candidate.description || candidate.title,
        ...(license ? { license } : {}),
        ...(Object.keys(materials).length > 0 ? { materials } : {}),
      };
    },
  };
}

function truncate(text: string, max: number): string {
  const chars = [...text.trim()];
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : chars.join("");
}
