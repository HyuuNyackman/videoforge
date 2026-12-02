import { execFile } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { Config } from "../core/config.js";
import { readManifest } from "../core/manifest.js";
import { GitBranch, type GitBranchOptions } from "../state/git-branch.js";

const execFileAsync = promisify(execFile);

export const ARCHIVE_BRANCH = "archive";
export const ARCHIVE_MANIFEST_FILE = "manifest.json";

/**
 * archive に置いてよいファイル (実行のディレクトリからの相対パス)。ここにないものは置かない。
 * 台本・題材・描画の入力のような、後から同じ動画を作り直すための軽いものだけ。
 * 動画・音声・画像は入れない。`render-input/audio/` の WAV も入れない。
 * 投稿の記録は、再開用の URL を外した `upload.public.json` だけ (`upload.json` は入れない)。
 */
export const ARCHIVE_ALLOWLIST: readonly string[] = [
  "topic.json",
  "script.json",
  "script.check.json",
  "script.facts.json",
  "script.outline.json",
  "script.draft.json",
  "script.review.json",
  "pronunciation-report.json",
  "shorts-status.json",
  "credits.json",
  "render-input/render-input.json",
  "publish.json",
  "upload.public.json",
];

/** 動画・音声・画像の拡張子。許可の一覧に入れてはいけない。 */
export const HEAVY_EXTENSIONS: readonly string[] = [
  ".mp4",
  ".mov",
  ".webm",
  ".wav",
  ".mp3",
  ".m4a",
  ".ogg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
];

export function isHeavyFile(path: string): boolean {
  return HEAVY_EXTENSIONS.includes(extname(path).toLowerCase());
}

export interface ArchivedFile {
  path: string;
  bytes: number;
}

/** 再現のための情報。`manifest.json` に書く。 */
export const ArchiveManifest = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1),
  archivedAt: z.iso.datetime({ offset: true }),
  /** 動画を作ったコードのコミット。これを checkout して作り直す */
  code: z.object({ sha: z.string().min(1) }),
  /** 実行で使った設定の写し */
  config: z.unknown(),
  /** 台本を作った LLM。台本を作る前に止まった実行では null */
  llm: z
    .object({
      client: z.string(),
      model: z.string(),
      attempts: z.number().optional(),
      promptVersion: z.string().optional(),
    })
    .nullable(),
  speech: z.object({
    engine: z.string(),
    /** エンジンの版。確かめられなかったときは null */
    engineVersion: z.string().nullable(),
    speed: z.number(),
    voices: z.record(z.string(), z.unknown()),
  }),
  remotion: z.object({ version: z.string() }),
  /** 段階ごとの記録 (実行の `manifest.json` の写し) */
  stages: z.unknown(),
  files: z.array(z.object({ path: z.string(), bytes: z.number() })),
  totalBytes: z.number(),
});
export type ArchiveManifest = z.infer<typeof ArchiveManifest>;

async function readJsonOptional(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** 許可の一覧にあって実行のディレクトリにあるファイルを、`outDir` に写す。 */
export async function collectArchiveFiles(runDir: string, outDir: string): Promise<ArchivedFile[]> {
  for (const path of ARCHIVE_ALLOWLIST) {
    if (isHeavyFile(path)) throw new Error(`許可の一覧に重いファイルがあります: ${path}`);
  }
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const files: ArchivedFile[] = [];
  for (const path of ARCHIVE_ALLOWLIST) {
    const from = join(runDir, path);
    let size: number;
    try {
      size = (await stat(from)).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    const to = join(outDir, path);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to);
    files.push({ path, bytes: size });
  }
  return files;
}

export interface BuildManifestInput {
  runId: string;
  runDir: string;
  config: Config;
  now: Date;
  /** コードのコミット */
  sha: string;
  remotionVersion: string;
  engineVersion: string | null;
  files: ArchivedFile[];
}

/** 再現のための `manifest.json` の中身を作る。 */
export async function buildArchiveManifest(input: BuildManifestInput): Promise<ArchiveManifest> {
  const check = await readJsonOptional(join(input.runDir, "script.check.json"));
  const parsedCheck = z
    .object({
      client: z.string(),
      model: z.string(),
      attempts: z.number().optional(),
      promptVersion: z.string().optional(),
    })
    .safeParse(check);
  const runManifest = await readManifest(input.runDir);
  const { speech } = input.config;
  const totalBytes = input.files.reduce((sum, f) => sum + f.bytes, 0);
  return {
    schemaVersion: 1,
    runId: input.runId,
    archivedAt: input.now.toISOString(),
    code: { sha: input.sha },
    config: input.config,
    llm: parsedCheck.success ? parsedCheck.data : null,
    speech: {
      engine: speech.engine,
      engineVersion: input.engineVersion,
      speed: speech.speed,
      voices: speech.voices,
    },
    remotion: { version: input.remotionVersion },
    stages: runManifest?.stages ?? {},
    files: input.files,
    totalBytes,
  };
}

/** コードのコミット。Actions では `GITHUB_SHA`、手元では `git rev-parse HEAD`。 */
export async function currentSha(env: Record<string, string | undefined>): Promise<string> {
  if (env.GITHUB_SHA) return env.GITHUB_SHA;
  const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"]);
  return stdout.trim();
}

/** `package.json` に書いた Remotion の版。 */
export async function remotionVersion(packageJsonPath = "package.json"): Promise<string> {
  const pkg = JSON.parse(await readFile(packageJsonPath, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  return pkg.dependencies?.remotion ?? "unknown";
}

/**
 * 実行のディレクトリから、archive に置くファイルと (`manifest` があれば) `manifest.json` を
 * `outDir` に作る。置いたファイルと大きさを返す。
 */
export async function stageArchive(options: {
  runDir: string;
  outDir: string;
  manifest?: Omit<BuildManifestInput, "runDir" | "files"> | undefined;
}): Promise<{ files: ArchivedFile[]; totalBytes: number }> {
  const files = await collectArchiveFiles(options.runDir, options.outDir);
  if (options.manifest) {
    const manifest = await buildArchiveManifest({
      ...options.manifest,
      runDir: options.runDir,
      files,
    });
    const text = `${JSON.stringify(manifest, null, 2)}\n`;
    await writeFile(join(options.outDir, ARCHIVE_MANIFEST_FILE), text);
    files.push({ path: ARCHIVE_MANIFEST_FILE, bytes: Buffer.byteLength(text) });
  }
  return { files, totalBytes: files.reduce((sum, f) => sum + f.bytes, 0) };
}

/** 実行ごとの置き場所: `runs/<日付 YYYY-MM-DD>/<runId>`。日付は実行の ID の先頭から取る。 */
export function archiveRunPath(runId: string, fallbackDate: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(?:-|$)/.exec(runId);
  const date = m ? `${m[1]}-${m[2]}-${m[3]}` : fallbackDate;
  return `runs/${date}/${runId}`;
}

/**
 * archive の置き場所。`ARCHIVE_REMOTE` があればそれ、なければ Actions の
 * `GITHUB_REPOSITORY` と `GITHUB_TOKEN` から作る (state と同じ)。どちらもなければ undefined。
 */
export function archiveStoreFromEnv(
  env: Record<string, string | undefined>,
): ArchiveStore | undefined {
  const remote =
    env.ARCHIVE_REMOTE ??
    (env.GITHUB_REPOSITORY && env.GITHUB_TOKEN
      ? `https://x-access-token:${env.GITHUB_TOKEN}@github.com/${env.GITHUB_REPOSITORY}.git`
      : undefined);
  return remote ? new ArchiveStore({ remote }) : undefined;
}

export type ArchiveStoreOptions = Omit<GitBranchOptions, "branch">;

/** 孤立ブランチ `archive` への書き込み。state と同じ git の処理 (競合の再試行) を使う。 */
export class ArchiveStore {
  readonly #branch: GitBranch;

  constructor(options: ArchiveStoreOptions) {
    this.#branch = new GitBranch({ ...options, branch: ARCHIVE_BRANCH });
  }

  /**
   * `dir` のファイルを `runs/<日付>/<runId>/` に置く。同じ名前のファイルは置き換え、
   * ほかのファイルは残す (生成のあとに、投稿の結果を足せる)。変更がなければコミットしない。
   */
  async push(options: { runId: string; dir: string; fallbackDate: string }): Promise<void> {
    const target = archiveRunPath(options.runId, options.fallbackDate);
    const names = await listFiles(options.dir);
    const allowed = new Set([...ARCHIVE_ALLOWLIST, ARCHIVE_MANIFEST_FILE]);
    const unexpected = names.filter((name) => !allowed.has(name));
    if (unexpected.length > 0) {
      throw new Error(`archive に置けないファイルがあります: ${unexpected.join(", ")}`);
    }
    await this.#branch.update(async (checkout) => {
      for (const name of names) {
        const to = join(checkout, target, name);
        await mkdir(dirname(to), { recursive: true });
        await copyFile(join(options.dir, name), to);
      }
    }, `chore: 実行 ${options.runId} の生成物を保存`);
  }
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...(await listFiles(dir, rel)));
    else out.push(rel);
  }
  return out.sort();
}
