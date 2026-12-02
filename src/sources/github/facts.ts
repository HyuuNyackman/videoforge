import { z } from "zod";
import type { SourceContext } from "../types.js";
import { createGithubClient } from "./client.js";

/** 足切りの判断に使う、リポジトリの外の事実。 */
export interface RepoFacts {
  /** 作者 (owner) のアカウントを作った日時 (ISO 8601) */
  authorCreatedAt?: string | undefined;
  /** README の本文。README がなければ undefined */
  readme?: string | undefined;
}

/**
 * README の本文を、足切りの確認と本文の取得で使い回すための入れ物 (キーは `github:<owner>/<repo>`)。
 * 足切りで取った README を、選んだあとにもう一度取らないために、同じものを両方に渡す。
 */
export type ReadmeCache = Map<string, string | undefined>;

const User = z.object({ created_at: z.string().optional() });

/**
 * `github:<owner>/<repo>` のキーから、作者のアカウントの作成日と README を取る。
 * 呼び出しは候補 1 件につき 2 回 (users API と README)。取れなかったときは投げる。
 */
export function createGithubFactsLoader(options: {
  token?: string | undefined;
  ctx: SourceContext;
  /** 取った README を入れる。本文の取得と共有すると、README を取り直さずに済む */
  readmeCache?: ReadmeCache;
}): (key: string) => Promise<RepoFacts> {
  const client = createGithubClient(options);
  return async (key) => {
    const slug = key.slice("github:".length);
    const owner = slug.split("/")[0];
    if (!owner) throw new Error(`GitHub のキーが不正です: ${key}`);
    const [user, readme] = await Promise.all([
      client.json(`/users/${owner}`),
      client.raw(`/repos/${slug}/readme`),
    ]);
    options.readmeCache?.set(key, readme);
    return { authorCreatedAt: User.parse(user).created_at, readme };
  };
}
