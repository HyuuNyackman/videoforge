import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pruneSnapshots, toDateString } from "./data.js";
import { GitBranch, StateError, type GitBranchOptions } from "./git-branch.js";
import { HISTORY_FILE, History, STARS_DIR, StarsSnapshot, type StateData } from "./schema.js";

export const STATE_BRANCH = "state";
/** 星のスナップショットを残す日数。これより古いものは書くときに消す。 */
export const SNAPSHOT_RETENTION_DAYS = 30;

export interface StateStoreOptions extends Omit<GitBranchOptions, "branch"> {
  /** 日付の基準。テスト用 */
  now?: () => Date;
}

/**
 * リポジトリの孤立ブランチ `state` に置く状態の読み書き。
 * git の処理 (浅い取得・競合の再試行) は `GitBranch` が行う。
 */
export class StateStore {
  readonly #branch: GitBranch;
  readonly #now: () => Date;

  constructor(options: StateStoreOptions) {
    this.#branch = new GitBranch({ ...options, branch: STATE_BRANCH });
    this.#now = options.now ?? (() => new Date());
  }

  /** 今の状態を読む。`state` ブランチがなければ空の状態を返す (作らない)。 */
  async read(): Promise<StateData> {
    return this.#branch.read(readData);
  }

  /**
   * 状態を読み、`mutate` で書き換え、30 日より古いスナップショットを消して、
   * コミットして push する。ブランチがなければ孤立したブランチとして作る。
   * push が競合したら、取り直して `mutate` をやり直す (上限つき)。
   * `mutate` は何度も呼ばれうるので、外の状態を変えない形で書く。
   */
  async update(mutate: (data: StateData) => void | Promise<void>): Promise<void> {
    await this.#branch.update(
      async (dir) => {
        const data = await readData(dir);
        await mutate(data);
        pruneSnapshots(data, toDateString(this.#now()), SNAPSHOT_RETENTION_DAYS);
        await writeData(dir, data);
      },
      `chore: 状態を更新 (${toDateString(this.#now())})`,
    );
  }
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
