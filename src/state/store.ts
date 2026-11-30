import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { pruneSnapshots, toDateString } from "./data.js";
import { HISTORY_FILE, History, STARS_DIR, StarsSnapshot, type StateData } from "./schema.js";

const execFileAsync = promisify(execFile);

export const STATE_BRANCH = "state";
/** 星のスナップショットを残す日数。これより古いものは書くときに消す。 */
export const SNAPSHOT_RETENTION_DAYS = 30;
export const DEFAULT_MAX_PUSH_ATTEMPTS = 5;

/** `state` ブランチの読み書きに失敗したときのエラー。 */
export class StateError extends Error {
  override name = "StateError";
}

export interface StateStoreOptions {
  /**
   * 状態を置くリモート (URL またはパス)。認証が要るときは、呼び出し側が
   * git の設定か URL で渡す。エラーの文面からは URL の認証情報を消す。
   */
  remote: string;
  /** 書き込みの上限回数 (競合のたびに取り直す)。既定 5 */
  maxPushAttempts?: number;
  /** 競合してから取り直すまでの待ち (ミリ秒)。既定 1000 */
  retryDelayMs?: number;
  /** 日付の基準。テスト用 */
  now?: () => Date;
  /** コミットの作者 */
  author?: { name: string; email: string };
  /** 作業用ディレクトリを作る場所。既定は OS の一時ディレクトリ */
  tempRoot?: string;
}

const DEFAULT_AUTHOR = {
  name: "github-actions[bot]",
  email: "41898282+github-actions[bot]@users.noreply.github.com",
};

/** 非 fast-forward などで、取り直せば通るかもしれない push の拒否。 */
const REJECTED = /\[rejected\]|non-fast-forward|fetch first|failed to update ref|cannot lock ref/i;

/**
 * リポジトリの孤立ブランチ `state` に置く状態の読み書き。
 * 毎回、使い捨てのディレクトリで `--depth=1` に取り、終わったら消す。
 */
export class StateStore {
  readonly #remote: string;
  readonly #maxAttempts: number;
  readonly #retryDelayMs: number;
  readonly #now: () => Date;
  readonly #author: { name: string; email: string };
  readonly #tempRoot: string;

  constructor(options: StateStoreOptions) {
    this.#remote = options.remote;
    this.#maxAttempts = options.maxPushAttempts ?? DEFAULT_MAX_PUSH_ATTEMPTS;
    this.#retryDelayMs = options.retryDelayMs ?? 1000;
    this.#now = options.now ?? (() => new Date());
    this.#author = options.author ?? DEFAULT_AUTHOR;
    this.#tempRoot = options.tempRoot ?? tmpdir();
    if (!Number.isInteger(this.#maxAttempts) || this.#maxAttempts < 1) {
      throw new StateError("maxPushAttempts は 1 以上の整数にしてください");
    }
  }

  /** 今の状態を読む。`state` ブランチがなければ空の状態を返す (作らない)。 */
  async read(): Promise<StateData> {
    return this.#withCheckout(async (dir) => (await this.#fetch(dir)).data);
  }

  /**
   * 状態を読み、`mutate` で書き換え、30 日より古いスナップショットを消して、
   * コミットして push する。ブランチがなければ孤立したブランチとして作る。
   * push が競合したら、取り直して `mutate` をやり直す (上限つき)。
   * `mutate` は何度も呼ばれうるので、外の状態を変えない形で書く。
   */
  async update(mutate: (data: StateData) => void | Promise<void>): Promise<void> {
    let lastError = "";
    for (let attempt = 1; attempt <= this.#maxAttempts; attempt++) {
      if (attempt > 1 && this.#retryDelayMs > 0) {
        const jitter = Math.random() * this.#retryDelayMs;
        await new Promise((resolve) => setTimeout(resolve, this.#retryDelayMs + jitter));
      }
      const pushed = await this.#withCheckout(async (dir) => {
        const { data } = await this.#fetch(dir);
        await mutate(data);
        pruneSnapshots(data, toDateString(this.#now()), SNAPSHOT_RETENTION_DAYS);
        await writeData(dir, data);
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
          `chore: 状態を更新 (${toDateString(this.#now())})`,
        ]);
        try {
          await this.#git(dir, ["push", "--quiet", "origin", `HEAD:refs/heads/${STATE_BRANCH}`]);
        } catch (error) {
          const message = errorText(error);
          if (!REJECTED.test(message)) throw error;
          return { ok: false as const, message };
        }
        return { ok: true as const };
      });
      if (pushed.ok) return;
      lastError = pushed.message;
    }
    throw new StateError(
      `state ブランチへの push が ${this.#maxAttempts} 回続けて競合しました\n${this.#redact(lastError)}`,
    );
  }

  /** 空のリポジトリを作り、リモートを足して、`fn` を呼ぶ。終わったら消す。 */
  async #withCheckout<T>(fn: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(this.#tempRoot, "videoforge-state-"));
    try {
      await this.#git(dir, ["init", "--quiet", "--initial-branch", STATE_BRANCH]);
      await this.#git(dir, ["remote", "add", "origin", this.#remote]);
      return await fn(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** リモートの `state` を浅く取り、作業ツリーに出す。なければ空 (孤立ブランチの初回)。 */
  async #fetch(dir: string): Promise<{ data: StateData; exists: boolean }> {
    const heads = await this.#git(dir, ["ls-remote", "--heads", "origin", STATE_BRANCH]);
    if (heads.trim() === "") return { data: { history: [], snapshots: [] }, exists: false };
    await this.#git(dir, ["fetch", "--quiet", "--depth=1", "origin", STATE_BRANCH]);
    await this.#git(dir, ["reset", "--quiet", "--hard", "FETCH_HEAD"]);
    return { data: await readData(dir), exists: true };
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
      const text = this.#redact(errorText(error));
      throw new StateError(`git ${args[0] ?? ""} に失敗しました\n${text}`, { cause: error });
    }
  }

  #redact(text: string): string {
    return redactCredentials(text);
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

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new StateError(`${path} を読めません (壊れています)`, { cause: error });
  }
}

async function readData(dir: string): Promise<StateData> {
  const history = await readJson(join(dir, HISTORY_FILE));
  const entries = history === undefined ? [] : History.parse(history).entries;
  const snapshots: StarsSnapshot[] = [];
  let names: string[] = [];
  try {
    names = await readdir(join(dir, STARS_DIR));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
    const snapshot = StarsSnapshot.parse(await readJson(join(dir, STARS_DIR, name)));
    if (`${snapshot.date}.json` !== name) {
      throw new StateError(
        `${STARS_DIR}/${name} の date (${snapshot.date}) がファイル名と違います`,
      );
    }
    snapshots.push(snapshot);
  }
  return { history: entries, snapshots };
}

async function writeData(dir: string, data: StateData): Promise<void> {
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(
    join(dir, HISTORY_FILE),
    json(History.parse({ schemaVersion: 1, entries: data.history })),
  );
  await rm(join(dir, STARS_DIR), { recursive: true, force: true });
  await mkdir(join(dir, STARS_DIR), { recursive: true });
  for (const snapshot of data.snapshots) {
    const parsed = StarsSnapshot.parse(snapshot);
    await writeFile(join(dir, STARS_DIR, `${parsed.date}.json`), json(parsed));
  }
}
