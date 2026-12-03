// robots.txt (RFC 9309) の読み取り。Allow / Disallow / Crawl-delay に加えて、
// AI の利用の意思表示 (`Content-Usage`・`Content-Signal`) も読む。

interface Group {
  agents: string[];
  /** 規則。`allow` は許可、`disallow` は禁止 */
  rules: { allow: boolean; pattern: string }[];
  crawlDelaySec?: number;
  usage: { path: string | undefined; prefs: Map<string, string> }[];
  signals: Map<string, string>[];
}

export interface Robots {
  groups: Group[];
}

const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);

/** 読み取る大きさの上限 (RFC 9309 は 500 KiB 以上を求める) */
const MAX_PARSE_BYTES = 512 * 1024;

export function parsePrefs(text: string): Map<string, string> {
  const prefs = new Map<string, string>();
  for (const part of text.split(",")) {
    const [key, value] = part.split("=").map((t) => t.trim().toLowerCase());
    if (key && value) prefs.set(key, value);
  }
  return prefs;
}

export function parseRobots(text: string): Robots {
  const groups: Group[] = [];
  let current: Group | undefined;
  let collectingAgents = false;
  const lines = text
    .slice(0, MAX_PARSE_BYTES)
    .replace(BOM, "")
    .split(/\r\n|\r|\n/);
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (!current || !collectingAgents) {
        current = { agents: [], rules: [], usage: [], signals: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      collectingAgents = true;
      continue;
    }
    collectingAgents = false;
    if (!current) continue;
    if (field === "allow" || field === "disallow") {
      // 空の Disallow は「禁止なし」。規則としては入れない
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    } else if (field === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelaySec = n;
    } else if (field === "content-usage") {
      const match = /^(\/\S*)\s+(.*)$/.exec(value);
      current.usage.push(
        match
          ? { path: match[1]!, prefs: parsePrefs(match[2]!) }
          : { path: undefined, prefs: parsePrefs(value) },
      );
    } else if (field === "content-signal") {
      current.signals.push(parsePrefs(value));
    }
  }
  return { groups };
}

/** その名前 (小文字) を名指しするグループをまとめる。 */
function groupsFor(robots: Robots, agent: string): Group[] {
  return robots.groups.filter((g) => g.agents.includes(agent.toLowerCase()));
}

/** robots.txt のパターン (`*` と末尾の `$`) が、パスの先頭に合うか。 */
export function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`).test(path);
}

/** 規則の中で、いちばん長く合うものが決める。同じ長さなら許可が勝つ。 */
function allowedBy(groups: readonly Group[], path: string): boolean {
  let best: { allow: boolean; length: number } | undefined;
  for (const group of groups) {
    for (const rule of group.rules) {
      if (!patternMatches(rule.pattern, path)) continue;
      const length = rule.pattern.length;
      if (!best || length > best.length || (length === best.length && rule.allow)) {
        best = { allow: rule.allow, length };
      }
    }
  }
  return best ? best.allow : true;
}

export interface RobotsInput {
  /** `/path?query` */
  path: string;
  /** 自分の名乗り (製品名) */
  agent: string;
  /** AI のクローラの名前の一覧 */
  aiCrawlers: readonly string[];
  contentUsageDenied: readonly string[];
  contentSignalDenied: readonly string[];
}

export interface RobotsDecision {
  /** 取らないときの決まりの名前 */
  deniedBy?: string;
  crawlDelaySec?: number;
}

/**
 * robots.txt の決まりを、パスに当てはめる。自分の名乗りのグループがなければ `*` を使う。
 * 名指しした AI のクローラのグループが禁じていても、取らない。
 */
export function decideRobots(robots: Robots, input: RobotsInput): RobotsDecision {
  const own = groupsFor(robots, input.agent);
  const star = groupsFor(robots, "*");
  const applicable = own.length > 0 ? own : star;
  if (!allowedBy(applicable, input.path)) return { deniedBy: "robots-disallow" };
  for (const name of input.aiCrawlers) {
    if (!allowedBy(groupsFor(robots, name), input.path)) return { deniedBy: "robots-ai-crawler" };
  }
  // 意思表示は、自分のグループと `*` のどちらにあっても守る
  for (const group of [...own, ...star]) {
    for (const entry of group.usage) {
      if (entry.path !== undefined && !patternMatches(entry.path, input.path)) continue;
      if (input.contentUsageDenied.some((key) => entry.prefs.get(key.toLowerCase()) === "n")) {
        return { deniedBy: "content-usage" };
      }
    }
    for (const signal of group.signals) {
      if (input.contentSignalDenied.some((key) => signal.get(key.toLowerCase()) === "no")) {
        return { deniedBy: "content-signal" };
      }
    }
  }
  const delay = applicable.find((g) => g.crawlDelaySec !== undefined)?.crawlDelaySec;
  return delay === undefined ? {} : { crawlDelaySec: delay };
}
