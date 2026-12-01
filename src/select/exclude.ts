import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Candidate } from "../core/index.js";
import { canonicalKey, repoKeyOfUrl } from "./keys.js";

/** `config/exclude.json`: 題材にしないものの一覧。初めは空。 */
export const ExcludeConfig = z.strictObject({
  /** タイトルと説明に含まれる語 (大文字小文字を区別しない) */
  keywords: z.array(z.string().min(1)).default([]),
  /** GitHub の持ち主 (リポジトリの owner) */
  owners: z.array(z.string().min(1)).default([]),
  /** 題材のキー (`github:<owner>/<repo>`。大文字小文字を区別しない) */
  keys: z.array(z.string().min(1)).default([]),
  /** ドメイン (サブドメインも含む) */
  domains: z.array(z.string().min(1)).default([]),
});
export type ExcludeConfig = z.infer<typeof ExcludeConfig>;

export function parseExcludeConfig(raw: unknown): ExcludeConfig {
  return ExcludeConfig.parse(raw);
}

export async function loadExcludeConfig(path: string): Promise<ExcludeConfig> {
  return parseExcludeConfig(JSON.parse(await readFile(path, "utf8")));
}

/** 除外の一覧に当たるとき、その理由。当たらなければ undefined。 */
export function matchExclude(candidate: Candidate, config: ExcludeConfig): string | undefined {
  const text = `${candidate.title}\n${candidate.description ?? ""}`.toLowerCase();
  for (const keyword of config.keywords) {
    if (text.includes(keyword.toLowerCase())) return `keyword:${keyword}`;
  }
  const repo = candidate.key.startsWith("github:") ? candidate.key : repoKeyOfUrl(candidate.url);
  if (repo) {
    const owner = repo.slice("github:".length).split("/")[0];
    if (config.owners.some((o) => o.toLowerCase() === owner)) return `owner:${owner}`;
  }
  if (config.keys.some((k) => canonicalKey(k) === canonicalKey(candidate.key))) {
    return `key:${candidate.key}`;
  }
  let host: string | undefined;
  try {
    host = new URL(candidate.url).hostname.toLowerCase();
  } catch {
    host = undefined;
  }
  if (host) {
    for (const domain of config.domains) {
      const d = domain.toLowerCase();
      if (host === d || host.endsWith(`.${d}`)) return `domain:${domain}`;
    }
  }
  return undefined;
}
