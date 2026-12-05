import { isRunOfDate, type Candidate } from "../core/index.js";
import { excludedKeys, type HistoryEntry } from "../state/index.js";
import { matchExclude, type ExcludeConfig } from "./exclude.js";
import { canonicalKey, repoKeyOfUrl } from "./keys.js";
import { TopicChoice, type TopicChooser } from "./model.js";
import { scoreCandidates } from "./score.js";
import { vetCandidates, type VetOptions } from "./vet.js";

/** LLM に渡す候補の数 */
export const CHOOSER_CANDIDATES = 5;

export interface SelectInput {
  candidates: readonly Candidate[];
  history: readonly HistoryEntry[];
  exclude: ExcludeConfig;
  dedupe: { publishedDays: number; selectedDays: number };
  /** `YYYY-MM-DD` (UTC)。state の日付と同じ */
  today: string;
  now: Date;
  chooser?: TopicChooser | undefined;
  /** 星の水増しなどの足切り。なければ足切りをしない */
  vet?: VetOptions | undefined;
  /** この実行の記録は除外に使わない (同じ実行で select をやり直したとき、別の題材にならないように) */
  runId?: string | undefined;
  /**
   * 日付 (`YYYYMMDD`)。この日の実行の `selected` は、除外に使わない。
   * 同じ日にやり直したとき、前の選択に押し出されて別の題材にならないようにする。
   * 投稿まで済んだもの (`published`) は、これに関わらず除外する。
   */
  retryDate?: string | undefined;
  log?: (message: string) => void;
  /**
   * 手元のメモから作った候補のキー。キーは URL なので、選ばれなかったものをログに出さない。
   * 足切りの後でも、LLM に渡す候補に、点数の高い順に `INBOX_SLOTS` 件までは入れる。
   */
  reserved?: ReadonlySet<string> | undefined;
}

/** LLM に渡す候補のうち、手元のメモの候補に空ける枠の数 */
export const INBOX_SLOTS = 2;

export interface SelectResult {
  candidate: Candidate;
  /** 重複の判定に使うキー。state の `selected` にはこれを書く */
  key: string;
  reason: string;
  /** "fixed" は、メモで題材を指定したとき (選ぶ段は動かさない) */
  method: "llm" | "score" | "fixed";
}

export class NoCandidateError extends Error {
  override name = "NoCandidateError";
}

/** 候補の重複と除外を外す。同じキーの候補は、先に並んだものを残す。 */
export function filterCandidates(input: SelectInput): Candidate[] {
  const log = input.log ?? (() => {});
  const history = input.history.filter(
    (e) =>
      e.runId !== input.runId &&
      !(
        input.retryDate !== undefined &&
        e.status === "selected" &&
        isRunOfDate(e.runId, input.retryDate)
      ),
  );
  const blocked = new Set(
    [...excludedKeys(history, input.today, input.dedupe)].map((key) => canonicalKey(key)),
  );
  const seen = new Set<string>();
  const kept: Candidate[] = [];
  const dropped = { history: 0, exclude: 0, duplicate: 0 };
  for (const candidate of input.candidates) {
    const key = canonicalKey(candidate.key);
    // リポジトリの Issue・PR の URL は、そのリポジトリを扱った記録にも当たる
    const repo = repoKeyOfUrl(candidate.url);
    if (blocked.has(key) || (repo !== undefined && blocked.has(repo))) {
      dropped.history += 1;
    } else if (matchExclude(candidate, input.exclude)) {
      dropped.exclude += 1;
    } else if (seen.has(key)) {
      dropped.duplicate += 1;
    } else {
      seen.add(key);
      kept.push(candidate);
    }
  }
  log(
    `候補 ${input.candidates.length} 件のうち、履歴で ${dropped.history} 件、除外の一覧で ${dropped.exclude} 件、重複で ${dropped.duplicate} 件を外しました`,
  );
  return kept;
}

/** 候補から今日の題材を 1 つ選ぶ。LLM が失敗・不正な答えのときは点数の 1 位。 */
export async function selectTopic(input: SelectInput): Promise<SelectResult> {
  const reserved = input.reserved ?? new Set<string>();
  const rawLog = input.log ?? (() => {});
  // 手元のメモの候補のキー (URL) を含む行は、中身を伏せて出す
  const log = (message: string) =>
    rawLog(
      [...reserved].some((key) => message.includes(key))
        ? "メモの候補について、詳細を伏せた記録があります"
        : message,
    );
  const kept = filterCandidates(input);
  if (kept.length === 0) throw new NoCandidateError("選べる題材がありません");

  const ranked = scoreCandidates(kept, input.history, input.today, input.now);
  // LLM に渡す候補も、LLM が失敗したときの 1 位も、足切りを通ったものから選ぶ
  const passed = input.vet
    ? await vetCandidates(
        ranked.map((s) => s.candidate),
        input.vet,
        { now: input.now, want: CHOOSER_CANDIDATES, log },
      )
    : ranked.map((s) => s.candidate);
  if (passed.length === 0) throw new NoCandidateError("足切りを通った題材がありません");
  const top = withReserved(passed, reserved);
  const first = top[0]!;
  const byScore: SelectResult = {
    candidate: first,
    key: canonicalKey(first.key),
    reason: "点数の 1 位",
    method: "score",
  };
  if (!input.chooser) return byScore;

  try {
    const choice = TopicChoice.parse(await input.chooser.choose({ candidates: top }));
    const picked = top.find((c) => c.key === choice.key);
    if (!picked) throw new Error(`候補にないキーが返りました: ${choice.key}`);
    return {
      candidate: picked,
      key: canonicalKey(picked.key),
      reason: choice.reason,
      method: "llm",
    };
  } catch (error) {
    log(
      `警告: ${input.chooser.id} での選定に失敗したので、点数の 1 位にします: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return byScore;
  }
}

/** 上位の候補に、手元のメモの候補 (高い順に `INBOX_SLOTS` 件まで) が入るようにする。 */
function withReserved(passed: readonly Candidate[], reserved: ReadonlySet<string>): Candidate[] {
  const base = passed.slice(0, CHOOSER_CANDIDATES);
  const wanted = passed.filter((c) => reserved.has(c.key)).slice(0, INBOX_SLOTS);
  const missing = wanted.filter((c) => !base.includes(c));
  if (missing.length === 0) return base;
  // 枠が足りないので、手元のメモでない候補を後ろから外す (missing があるとき base は満杯)
  const keep = [...base];
  let drop = missing.length;
  for (let i = keep.length - 1; i >= 0 && drop > 0; i--) {
    if (!reserved.has(keep[i]!.key)) {
      keep.splice(i, 1);
      drop -= 1;
    }
  }
  const chosen = new Set([...keep, ...missing]);
  return passed.filter((c) => chosen.has(c));
}
