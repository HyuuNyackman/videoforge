/** GitHub の REST API の、ここで使う部分だけの小さなクライアント。 */

export interface WorkflowRun {
  id: number;
  status: string | null;
  conclusion: string | null;
  /** UTC の ISO 形式 */
  created_at: string;
  html_url: string;
}

export interface RunArtifact {
  id: number;
  name: string;
  expired: boolean;
}

export class GitHubApiError extends Error {
  override name = "GitHubApiError";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface GitHubApi {
  /** 成功した実行を新しい順に返す */
  listSuccessfulRuns(workflow: string): Promise<WorkflowRun[]>;
  listRunArtifacts(runId: number): Promise<RunArtifact[]>;
}

export interface GitHubClientOptions {
  /** `owner/repo` */
  repository: string;
  token: string;
  fetch?: typeof fetch;
  apiUrl?: string;
}

const API_VERSION = "2022-11-28";

/** `GITHUB_REPOSITORY` と `GITHUB_TOKEN` から作る。足りなければ理由つきのエラー。 */
export function githubApiFromEnv(
  env: Record<string, string | undefined>,
  fetchFn?: typeof fetch,
): GitHubApi {
  const repository = env.GITHUB_REPOSITORY;
  const token = env.GITHUB_TOKEN;
  if (!repository || !token) {
    throw new Error("GITHUB_REPOSITORY と GITHUB_TOKEN が要ります");
  }
  return createGitHubApi({ repository, token, ...(fetchFn ? { fetch: fetchFn } : {}) });
}

export function createGitHubApi(options: GitHubClientOptions): GitHubApi {
  if (!/^[\w.-]+\/[\w.-]+$/.test(options.repository)) {
    throw new Error(`リポジトリの形が正しくありません: ${options.repository}`);
  }
  const fetchFn = options.fetch ?? globalThis.fetch;
  const base = `${options.apiUrl ?? "https://api.github.com"}/repos/${options.repository}`;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchFn(`${base}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${options.token}`,
        "X-GitHub-Api-Version": API_VERSION,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    if (!response.ok) {
      // 応答の本文は載せない (トークンやヘッダーを含みうるため、状態と経路だけ)
      throw new GitHubApiError(
        `GitHub API が ${response.status} を返しました: ${init.method ?? "GET"} ${path.split("?")[0]}`,
        response.status,
      );
    }
    return (await response.json()) as T;
  }

  return {
    async listSuccessfulRuns(workflow) {
      const data = await request<{ workflow_runs: WorkflowRun[] }>(
        `/actions/workflows/${encodeURIComponent(workflow)}/runs?status=success&per_page=30`,
      );
      return data.workflow_runs;
    },
    async listRunArtifacts(runId) {
      const data = await request<{ artifacts: RunArtifact[] }>(
        `/actions/runs/${runId}/artifacts?per_page=100`,
      );
      return data.artifacts;
    },
  };
}
