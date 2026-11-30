import { githubRepoKey, normalizeUrl } from "../sources/keys.js";

/**
 * 重複の判定に使うキー。`github:` のキーはそのまま、URL のキーは https にそろえて
 * 正規化する (`http` と `https`、末尾の `/`、`utm_*` の違いを同じ題材とみなす)。
 * 履歴に残っている古い形のキーも、同じ関数で比べる。
 */
export function canonicalKey(key: string): string {
  if (key.startsWith("github:")) return key.toLowerCase();
  try {
    const url = new URL(key);
    if (url.protocol === "http:") url.protocol = "https:";
    const repo = githubRepoKey(url.toString());
    return repo ?? normalizeUrl(url.toString());
  } catch {
    return key;
  }
}

/**
 * GitHub のリポジトリの下の URL (`/<owner>/<repo>/issues/1`、`/pull/2` など) が
 * 属するリポジトリのキー。リポジトリの外の URL は undefined。
 */
export function repoKeyOfUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    const [owner, repo] = parsed.pathname.split("/").filter(Boolean);
    if (!owner || !repo) return undefined;
    return githubRepoKey(`https://${parsed.hostname}/${owner}/${repo}`);
  } catch {
    return undefined;
  }
}
