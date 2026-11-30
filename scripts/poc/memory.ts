import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** `ps -e -o pid=,ppid=,rss=` の出力から、root とその子孫の RSS (KB) の合計を出す。 */
export function sumTreeRssKb(psOutput: string, rootPid: number): number {
  const rows = psOutput
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number))
    .filter((r) => r.length === 3 && r.every(Number.isFinite)) as [number, number, number][];
  const children = new Map<number, number[]>();
  const rss = new Map<number, number>();
  for (const [pid, ppid, kb] of rows) {
    rss.set(pid, kb);
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  let total = 0;
  const stack = [rootPid];
  const seen = new Set<number>();
  while (stack.length > 0) {
    const pid = stack.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += rss.get(pid) ?? 0;
    stack.push(...(children.get(pid) ?? []));
  }
  return total;
}

const UNITS: Record<string, number> = {
  b: 1,
  kb: 1000,
  kib: 1024,
  mb: 1e6,
  mib: 1024 ** 2,
  gb: 1e9,
  gib: 1024 ** 3,
};

/** `docker stats` の `MemUsage` (例: `123.4MiB / 9.7GiB`) の使用量を MB (1,048,576 バイト) で返す。 */
export function parseDockerMemUsage(text: string): number {
  const m = /^\s*([\d.]+)\s*([A-Za-z]+)\s*\//.exec(text);
  const unit = m?.[2] === undefined ? undefined : UNITS[m[2].toLowerCase()];
  if (!m || unit === undefined) throw new Error(`docker stats の出力を読めません: ${text}`);
  return (Number(m[1]) * unit) / 1024 ** 2;
}

/** 定期的に `sample` を呼び、最大の値を覚える。`stop` で最後に 1 回測って、最大を返す。 */
export function startPeakSampler(sample: () => Promise<number>, intervalMs: number) {
  let peak = 0;
  let stopped = false;
  let inflight: Promise<void> = Promise.resolve();
  const tick = async () => {
    try {
      peak = Math.max(peak, await sample());
    } catch {
      // 一時的な失敗は無視する。最大を取りこぼすだけ
    }
  };
  const timer = setInterval(() => {
    if (!stopped) inflight = inflight.then(tick);
  }, intervalMs);
  return {
    async stop(): Promise<number> {
      stopped = true;
      clearInterval(timer);
      await inflight;
      await tick();
      return peak;
    },
  };
}

/** このプロセスと子孫の RSS の合計 (MB) を測る関数。 */
export function processTreeSampler(rootPid = process.pid): () => Promise<number> {
  return async () => {
    const { stdout } = await run("ps", ["-e", "-o", "pid=,ppid=,rss="]);
    return sumTreeRssKb(stdout, rootPid) / 1024;
  };
}

/** コンテナのメモリの使用量 (MB) を測る関数。 */
export function dockerMemorySampler(container: string): () => Promise<number> {
  return async () => {
    const { stdout } = await run("docker", [
      "stats",
      "--no-stream",
      "--format",
      "{{.MemUsage}}",
      container,
    ]);
    return parseDockerMemUsage(stdout);
  };
}
