// 候補の重複キー。GitHub のリポジトリを指す URL は、GitHub のソースと同じ
// `github:<owner>/<repo>` (小文字) に寄せる。それ以外は正規化した URL。

// `github.com/<第 1 階層>` がリポジトリの持ち主ではない名前
const RESERVED_OWNERS = new Set([
  "about",
  "apps",
  "collections",
  "events",
  "explore",
  "features",
  "login",
  "marketplace",
  "new",
  "notifications",
  "orgs",
  "pricing",
  "search",
  "security",
  "settings",
  "sponsors",
  "topics",
  "trending",
]);

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);

/** `https://github.com/<owner>/<repo>` ちょうどのとき `github:<owner>/<repo>`。 */
export function githubRepoKey(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (!GITHUB_HOSTS.has(parsed.hostname.toLowerCase())) return undefined;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) return undefined;
  const owner = parts[0]!;
  const repo = parts[1]!.replace(/\.git$/i, "");
  if (RESERVED_OWNERS.has(owner.toLowerCase())) return undefined;
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(owner)) return undefined;
  if (!/^[A-Za-z0-9._-]+$/.test(repo) || repo === "." || repo === "..") return undefined;
  return `github:${owner}/${repo}`.toLowerCase();
}

/** 追跡用のパラメータと断片を外し、ホストを小文字にした URL。 */
export function normalizeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  for (const name of [...parsed.searchParams.keys()]) {
    if (name.startsWith("utm_") || name === "ref" || name === "fbclid") {
      parsed.searchParams.delete(name);
    }
  }
  let text = parsed.toString();
  if (parsed.pathname !== "/" && text.endsWith("/") && !parsed.search) text = text.slice(0, -1);
  return text;
}

/** 候補のキーと種類。GitHub のリポジトリなら `repo`、それ以外は `fallbackKind`。 */
export function keyForUrl<K extends string>(
  url: string,
  fallbackKind: K,
): { key: string; kind: "repo" | K } {
  const repo = githubRepoKey(url);
  if (repo) return { key: repo, kind: "repo" };
  return { key: normalizeUrl(url), kind: fallbackKind };
}
