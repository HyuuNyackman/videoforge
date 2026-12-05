import { stat } from "node:fs/promises";
import { join } from "node:path";
import { addNotes, InboxCryptoError, scanInbox, type InboxStore } from "../inbox/index.js";
import { inboxStoreFromEnv } from "../select/index.js";
import { LLM_PROVIDER_CHOICES, type LlmProviderChoice } from "../llm/index.js";
import { toDateString } from "../state/index.js";

export const INBOX_USAGE = `手元のメモ (題材の候補):
  vf inbox push --vault <vault のパス> [--inbox <Inbox のディレクトリ名>] [--dry-run]
    <vault>/<Inbox> (既定は Inbox) の .md から、題 (# 見出し) と URL だけを取り出し、
    暗号化して state ブランチの待ち行列に足す。本文のほかの文は読まず、持たない。
    環境変数 VF_INBOX_KEY (base64 の 32 バイト) と、state の置き場 (STATE_REMOTE など) が要る。`;

export interface LocalInboxArgs {
  command: string;
  /** `--inbox-vault` (vault のパス) */
  vault: string | undefined;
  /** `--inbox` (Inbox のディレクトリ名。既定は Inbox) */
  inbox: string | undefined;
  /** `--inbox-note` (メモのファイル名) */
  note: string | undefined;
}

/**
 * 手元の実行で、vault の Inbox を直接読む指定を作る。指定がなければ undefined。
 * GitHub Actions では使えない (環境変数 GITHUB_ACTIONS があれば拒否する)。
 * 理由には、メモの題・ファイル名・URL を入れない。
 */
export async function localInboxFromArgs(
  args: LocalInboxArgs,
  env: Record<string, string | undefined>,
): Promise<{ dir: string; note?: string } | undefined> {
  if (args.vault === undefined) {
    if (args.note !== undefined) throw new Error("--inbox-note には --inbox-vault が要ります");
    if (args.inbox !== undefined) throw new Error("--inbox は --inbox-vault と一緒に使います");
    return undefined;
  }
  if (env.GITHUB_ACTIONS !== undefined) {
    throw new Error("--inbox-vault は手元の実行だけで使えます (GitHub Actions では使えません)");
  }
  if (args.command !== "generate") {
    throw new Error("--inbox-vault は generate だけで使えます");
  }
  const dir = join(args.vault, args.inbox ?? "Inbox");
  try {
    if (!(await stat(dir)).isDirectory()) throw new Error("not a directory");
  } catch {
    throw new Error(
      "Inbox のディレクトリが見つかりません (--inbox-vault と --inbox を確かめてください)",
    );
  }
  return args.note === undefined ? { dir } : { dir, note: args.note };
}

export interface InboxCommandArgs {
  action: string | undefined;
  vault: string | undefined;
  inbox: string | undefined;
  dryRun: boolean;
}

export interface InboxCommandDeps {
  env: Record<string, string | undefined>;
  now: () => Date;
  log: (message: string) => void;
  /** 待ち行列の置き場を差し替える (テスト用) */
  store?: Pick<InboxStore, "update"> | undefined;
}

/**
 * `vf inbox push`。メモの題・URL・ファイル名はログに出さず、数だけ出す。
 * 終了コードを返す。
 */
export async function runInboxCommand(
  args: InboxCommandArgs,
  deps: InboxCommandDeps,
): Promise<number> {
  const { log } = deps;
  if (args.action !== "push") {
    log(`不明な inbox のコマンドです\n\n${INBOX_USAGE}`);
    return 2;
  }
  if (!args.vault) {
    log(`inbox push には --vault が要ります\n\n${INBOX_USAGE}`);
    return 2;
  }
  const dir = join(args.vault, args.inbox ?? "Inbox");
  try {
    if (!(await stat(dir)).isDirectory()) throw new Error("not a directory");
  } catch {
    log("エラー: Inbox のディレクトリが見つかりません (--vault と --inbox を確かめてください)");
    return 1;
  }

  let store = deps.store;
  if (!store && !args.dryRun) {
    if (!deps.env.VF_INBOX_KEY?.trim()) {
      log("エラー: VF_INBOX_KEY がありません (鍵の作り方は README を見てください)");
      return 1;
    }
    try {
      store = inboxStoreFromEnv(deps.env);
    } catch (error) {
      if (!(error instanceof InboxCryptoError)) throw error;
      log(`エラー: ${error.message}`);
      return 1;
    }
    if (!store) {
      log("エラー: state の置き場がありません (STATE_REMOTE か GITHUB_REPOSITORY と GITHUB_TOKEN)");
      return 1;
    }
  }

  const scan = await scanInbox(dir);
  log(
    `Inbox: ${scan.total} 件を読み、URL のあるメモ ${scan.notes.length} 件 (URL なし ${scan.withoutUrl} 件、読めない ${scan.unreadable} 件)`,
  );
  if (args.dryRun || !store) {
    log("dry-run なので、待ち行列には足しません");
    return 0;
  }
  let added = 0;
  await store.update((queue) => {
    // 競合で呼び直されるので、毎回数え直す
    added = addNotes(queue, scan.notes, toDateString(deps.now()));
    return added > 0;
  });
  log(`待ち行列に ${added} 件を足しました (すでにあるものは足し直しません)`);
  return 0;
}

/**
 * `--llm` (または環境変数 `VF_LLM`) の値から、使う LLM の提供元を決める。指定がなければ undefined
 * (設定の順で Gemini と Claude の API を使う)。`claude-code` は手元の実行だけで、GitHub Actions では拒否する。
 * `--inbox-body` (メモの本文を台本の材料にする) は、`claude-code` と `--inbox-vault` が要る。
 */
export function llmProviderFromArgs(
  args: { llm: string | undefined; inboxBody: boolean; hasInboxVault: boolean },
  env: Record<string, string | undefined>,
): LlmProviderChoice | undefined {
  const value = args.llm ?? (env.VF_LLM?.trim() ? env.VF_LLM.trim() : undefined);
  const provider = LLM_PROVIDER_CHOICES.find((choice) => choice === value);
  if (value !== undefined && provider === undefined) {
    throw new Error(`--llm に指定できない値です: ${value} (${LLM_PROVIDER_CHOICES.join(", ")})`);
  }
  if (provider !== undefined && env.GITHUB_ACTIONS !== undefined) {
    throw new Error("--llm claude-code は手元の実行だけで使えます (GitHub Actions では使えません)");
  }
  if (args.inboxBody) {
    if (!args.hasInboxVault) throw new Error("--inbox-body には --inbox-vault が要ります");
    if (provider !== "claude-code") {
      throw new Error(
        "--inbox-body には --llm claude-code が要ります (メモの本文は外の API に渡しません)",
      );
    }
  }
  return provider;
}
