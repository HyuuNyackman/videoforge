import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_PUSH_ATTEMPTS = 5;

/** 孤立ブランチの読み書きに失敗したときのエラー。 */
export class StateError extends Error {
  override name = "StateError";
}

export interface GitBranchOptions {
  /**
   * 置き場のリモート (URL またはパス)。認証が要るときは、呼び出し側が
   * git の設定か URL で渡す。エラーの文面からは URL の認証情報を消す。
   */
  remote: string;
  /** 読み書きするブランチ名 */
  branch: string;
  /** 書き込みの上限回数 (競合のたびに取り直す)。既定 5 */
  maxPushAttempts?: number | undefined;
  /** 競合してから取り直すまでの待ち (ミリ秒)。既定 1000 */
  retryDelayMs?: number | undefined;
  /** コミットの作者 */
  author?: { name: string; email: string } | undefined;
  /** 作業用ディレクトリを作る場所。既定は OS の一時ディレクトリ */
  tempRoot?: string | undefined;
}

const DEFAULT_AUTHOR = {
  name: "github-actions[bot]",
  email: "41898282+github-actions[bot]@users.noreply.github.com",
};

/** 非 fast-forward などで、取り直せば通るかもしれない push の拒否。 */
const REJECTED = /\[rejected\]|non-fast-forward|fetch first|failed to update ref|cannot lock ref/i;

/**
 * リポジトリの孤立ブランチを読み書きする。
 * 毎回、使い捨てのディレクトリで `--depth=1` に取り、終わったら消す。
 * push が競合したら、取り直して書き込みをやり直す (上限つき)。
 */
export class GitBranch {
  readonly #remote: string;
  readonly #branch: string;
  readonly #maxAttempts: number;
  readonly #retryDelayMs: number;
  readonly #author: { name: string; email: string };
  readonly #tempRoot: string;

  constructor(options: GitBranchOptions) {
    this.#remote = options.remote;
    this.#branch = options.branch;
    this.#maxAttempts = options.maxPushAttempts ?? DEFAULT_MAX_PUSH_ATTEMPTS;
    this.#retryDelayMs = options.retryDelayMs ?? 1000;
    this.#author = options.author ?? DEFAULT_AUTHOR;
    this.#tempRoot = options.tempRoot ?? tmpdir();
    if (!Number.isInteger(this.#maxAttempts) || this.#maxAttempts < 1) {
      throw new StateError("maxPushAttempts は 1 以上の整数にしてください");
    }
  }

  /** ブランチを作業ツリーに出して (なければ空のまま) `fn` を呼ぶ。ブランチは作らない。 */
  async read<T>(fn: (dir: string) => Promise<T>): Promise<T> {
    return this.#withCheckout(async (dir) => {
      await this.#fetch(dir);
      return fn(dir);
    });
  }

  /**
   * 最新を取り、`mutate` で作業ツリーを書き換え、コミットして push する。
   * ブランチがなければ孤立したブランチとして作る。変更がなければ何もしない。
   * 競合したら取り直して `mutate` をやり直すので、`mutate` は外の状態を変えない形で書く。
   */
  async update(mutate: (dir: string) => Promise<void>, message: string): Promise<void> {
    let lastError = "";
    for (let attempt = 1; attempt <= this.#maxAttempts; attempt++) {
      if (attempt > 1 && this.#retryDelayMs > 0) {
        const jitter = Math.random() * this.#retryDelayMs;
        await new Promise((resolve) => setTimeout(resolve, this.#retryDelayMs + jitter));
      }
      const pushed = await this.#withCheckout(async (dir) => {
        await this.#fetch(dir);
        await mutate(dir);
        await this.#git(dir, ["add", "--all"]);
        const status = await this.#git(dir, ["status", "--porcelain"]);
        if (status.trim() === "") return { ok: true as const };
        await this.#git(dir, [
          "-c",
          `user.name=${this.#author.name}`,
          "-c",
          `user.email=${this.#author.email}`,
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--quiet",
          "-m",
          message,
        ]);
        try {
          await this.#git(dir, ["push", "--quiet", "origin", `HEAD:refs/heads/${this.#branch}`]);
        } catch (error) {
          const text = errorText(error);
          if (!REJECTED.test(text)) throw error;
          return { ok: false as const, message: text };
        }
        return { ok: true as const };
      });
      if (pushed.ok) return;
      lastError = pushed.message;
    }
    throw new StateError(
      `${this.#branch} ブランチへの push が ${this.#maxAttempts} 回続けて競合しました\n${redactCredentials(lastError)}`,
    );
  }

  /** 空のリポジトリを作り、リモートを足して、`fn` を呼ぶ。終わったら消す。 */
  async #withCheckout<T>(fn: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(this.#tempRoot, "videoforge-branch-"));
    try {
      await this.#git(dir, ["init", "--quiet", "--initial-branch", this.#branch]);
      await this.#git(dir, ["remote", "add", "origin", this.#remote]);
      return await fn(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** リモートのブランチを浅く取り、作業ツリーに出す。なければ何もしない (孤立ブランチの初回)。 */
  async #fetch(dir: string): Promise<void> {
    const heads = await this.#git(dir, ["ls-remote", "--heads", "origin", this.#branch]);
    if (heads.trim() === "") return;
    await this.#git(dir, ["fetch", "--quiet", "--depth=1", "origin", this.#branch]);
    await this.#git(dir, ["reset", "--quiet", "--hard", "FETCH_HEAD"]);
  }

  async #git(cwd: string, args: string[]): Promise<string> {
    try {
      const { stdout } = await execFileAsync("git", args, {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        maxBuffer: 16 * 1024 * 1024,
      });
      return stdout;
    } catch (error) {
      const text = redactCredentials(errorText(error));
      throw new StateError(`git ${args[0] ?? ""} に失敗しました\n${text}`, { cause: error });
    }
  }
}

/** エラーの文面にある URL の認証情報 (`https://user:token@host`) を伏せる。 */
export function redactCredentials(text: string): string {
  return text.replace(/\/\/[^/@\s]+@/g, "//***@");
}

function errorText(error: unknown): string {
  if (error instanceof StateError) return error.message;
  const e = error as { stderr?: string; message?: string };
  return e.stderr ?? e.message ?? String(error);
}
