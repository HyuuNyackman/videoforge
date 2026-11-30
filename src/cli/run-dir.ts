import { access, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { newManifest, readManifest, writeManifest } from "../core/manifest.js";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * 題材が決まる前の仮の実行 (`runs/<仮の ID>`) を、決まった ID の場所へ移す。
 * 同じ ID の実行がすでにあれば (同じ日に同じ題材でやり直したとき)、その実行を使い、仮のほうは捨てる。
 */
export async function adoptRunDir(options: {
  runsDir: string;
  provisionalId: string;
  runId: string;
  now: Date;
}): Promise<"moved" | "existing"> {
  const from = join(options.runsDir, options.provisionalId);
  const to = join(options.runsDir, options.runId);
  if (await exists(to)) {
    await rm(from, { recursive: true, force: true });
    return "existing";
  }
  await rename(from, to);
  const manifest = (await readManifest(to)) ?? newManifest(options.runId, options.now);
  await writeManifest(to, { ...manifest, runId: options.runId });
  return "moved";
}
