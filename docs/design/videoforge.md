# 設計メモ: videoforge (最初の版)

- 状態: 提案 (人の承認待ち)
- 書いた日: 2026-11-30
- 元にした調査メモ:
  - 「2026-11-30 YouTube と Google の制約」 (以下「制約の調査」)
  - 「2026-11-30 自動動画の技術の構成」 (以下「構成の調査」)
- 関係する ADR:
  - [0001 言語と描画の方式](../adr/0001-language-and-rendering.md)
  - [0002 音声の合成エンジン](../adr/0002-speech-engine.md)
  - [0003 題材の取得方法](../adr/0003-topic-sources.md)
  - [0004 YouTube の OAuth の方式](../adr/0004-youtube-oauth.md) (人の決定待ち)
  - [0005 実行をまたぐ状態の置き場所](../adr/0005-state-storage.md)

外部のサービスの値 (モデル名・クォータ・無料枠・料金) は、すべて 2026-11-30 の調査の値。実装の前に公式のページで見直し、コードでは定数か設定にまとめて、確かめた日をコメントに書く (`AGENTS.md` の決まり)。

## 1. 目的と範囲

技術ニュース (GitHub で伸びているリポジトリ、技術記事、製品の発表など) を題材に、日本語の解説動画を毎日 1 本、自動で作り、YouTube に**非公開**で上げる。持ち主が YouTube Studio で見て、公開する。費用は 0 円を目指す。

- 視聴者: 新しい技術の動きを短く知りたい日本語の開発者
- 運用者: 持ち主 1 人
- 形式: 主は横の通常動画 (16:9、3〜5 分)。副で縦の Shorts (9:16、60 秒以下) を、同じ台本から作れるようにする
- 題材は「ソース」として差し替えられる。後から記事・製品・ニュースなど、技術以外の題材にも使える作りにする

やらないこと (最初の版): 収益化の最適化、複数のチャンネル、多言語、サムネイルの A/B テスト、公開への切り替え (人が Studio で行う)。

## 2. 全体の構成

```
            ┌──────────── prepare ジョブ ────────────┐  ┌──── produce ジョブ ────┐  ┌──── publish ジョブ ────┐
cron ──▶   collect ─▶ select ─▶ script                  synth ─▶ render             upload ─▶ record
            (Source)   (重複除外)  (LLM + Zod)             (VOICEVOX)  (Remotion)       (YouTube)   (state ブランチ)
              │           ▲                                                            │           │
              └───────────┴──────── state ブランチ (星のスナップショット・投稿の履歴) ◀──────────┘
```

段階 (stage) は 7 つ。どれも「前の段階の出力ファイルを読み、自分の出力ファイルを書く」純粋に近い処理にする。段階の間はファイル (JSON・WAV・MP4) だけで受け渡す。

| 段階 | 入力 | 出力 (実行のディレクトリ `runs/<runId>/` の下) | 外部 |
| --- | --- | --- | --- |
| collect | 設定 (`sources`)、前日の星のスナップショット | `candidates.json` (`Candidate[]`)、`stars-snapshot.json` | GitHub API、RSS、HN API |
| select | `candidates.json`、投稿の履歴 | `topic.json` (`Topic`、本文の抜粋つき) | GitHub API (README)、LLM (任意) |
| script | `topic.json` | `script.json` (`Script`)、`script.check.json` (検査の結果) | Gemini → Groq |
| synth | `script.json` | `audio/<lineId>.wav`、`timeline.json` (`Timeline`) | VOICEVOX ENGINE |
| render | `script.json`、`timeline.json`、`audio/` | `landscape.mp4`、`shorts.mp4` (任意)、`thumbnail.png` | なし (Remotion) |
| upload | 動画、`script.json`、`timeline.json` | `upload.json` (`UploadResult`: 動画の ID ごと) | YouTube Data API |
| record | `stars-snapshot.json`、`topic.json`、`upload.json` | state ブランチへのコミット | GitHub (git push) |

`runId` は `YYYYMMDD-<短いハッシュ>` (日本時間の日付 + 題材のキーのハッシュ)。`runs/` は `.gitignore` に入れる。

### 2.1 途中から再実行できる作り

- 各段階は、出力ファイルと一緒に `runs/<runId>/manifest.json` に「段階・入力のハッシュ・出力のパス・終わった時刻」を書く。
- 実行器 (`pipeline run`) は `--from <stage>` と `--to <stage>` を受け取る。指定がなければ、manifest で「入力のハッシュが同じで出力がある」段階を飛ばす。
- CLI の例 (予定):
  - `pnpm vf run` (全部)
  - `pnpm vf run --from synth --run-id 20261201-ab12` (台本を直して、音声から作り直す)
  - `pnpm vf run --to script` (台本まで。LLM の試行)
  - `pnpm vf run --dry-run` (upload を投稿しない実装に差し替える)
- Actions では、ジョブごとに `runs/<runId>/` を artifact (保持 7 日) で次のジョブに渡す。失敗したジョブだけを GitHub の「Re-run failed jobs」でやり直せる。別の日の実行の続きは、`workflow_dispatch` の入力 `run_id` と `from_stage` で、前の実行の artifact を取ってから始める。
- **upload は二重に投稿しない。** upload の前に `upload.json` と state の投稿の履歴を見て、同じ `runId` と形式で `videoId` があれば飛ばす。YouTube の再開可能なアップロード (resumable upload) の途中の失敗は、同じセッションの URL で続きを送る。投稿が成功して記録の前に落ちたときに備え、投稿の直後に `upload.json` を artifact に書く。

## 3. 部品の境界と差し替え方

段階の中の外部依存は、すべてインターフェースの後ろに置く。実装は設定 (`videoforge.config.ts`) の ID で選ぶ。テストでは同じインターフェースのモックを渡す。

```ts
// 題材のソース。題材の種類を足すときは、これを実装して設定に足すだけにする
interface Source {
  id: string; // "github-search" | "rss" | "hn" など
  fetchCandidates(ctx: SourceContext): Promise<Candidate[]>;
  fetchDetail(candidate: Candidate, ctx: SourceContext): Promise<TopicDetail>;
}

// 台本を作る LLM。構造化出力 (JSON スキーマ) で返し、呼び出し側が Zod で検証する
interface ScriptModel {
  id: string; // "gemini" | "groq"
  generateJson(req: { system: string; prompt: string; jsonSchema: object }): Promise<unknown>;
}

// 音声の合成エンジン
interface SpeechEngine {
  id: string; // "voicevox" | "aivisspeech" | "gemini-tts"
  synthesize(req: { text: string; voice: VoiceRef }): Promise<{ wav: Uint8Array; durationMs: number }>;
  credit(voice: VoiceRef): string | null; // 概要欄に入れる表記 (例: "VOICEVOX:ずんだもん")
}

// 描画
interface Renderer {
  id: string; // "remotion" | "ffmpeg"
  render(props: RenderProps, format: VideoFormat, outPath: string): Promise<void>;
  renderThumbnail(props: RenderProps, outPath: string): Promise<void>;
}

// 投稿。YouTube の実装は privacyStatus を "private" に固定し、引数で変えられない
interface Publisher {
  id: string; // "youtube" | "dry-run"
  upload(video: VideoFile, meta: VideoMetadata): Promise<{ videoId: string }>;
}
```

- **ソース**: GitHub Search (+ 星の前日差)、RSS、HN の 3 つから始める ([ADR 0003](../adr/0003-topic-sources.md))。`Candidate` に `kind` (`repo` / `article` / `product` / `news`) を持たせ、描画の部品 (リポジトリのカード、記事のカード) を `kind` と台本の `visual` で選ぶ。
- **台本の LLM**: `ScriptModel` を並べた「予備の連鎖」で呼ぶ。1 つのモデルで「スキーマの検証の失敗 → エラーを足して 1 回だけ作り直し」、それでも駄目なら次へ。順は Gemini (3.x 系 Flash) → Gemini (別の 3.x のモデル) → Groq (`gpt-oss-120b`)。モデル名は設定の定数。
- **音声**: VOICEVOX ENGINE の HTTP API ([ADR 0002](../adr/0002-speech-engine.md))。AivisSpeech は API が互換なので、同じ実装でエンドポイントと話者の ID を変えるだけで試せる。台本の `speaker` から声への対応は設定に置き、LLM には声を選ばせない。
- **描画**: Remotion ([ADR 0001](../adr/0001-language-and-rendering.md))。PoC で遅ければ FFmpeg 直の `Renderer` に替える (§10)。描画への入力は `RenderProps` (台本 + タイムライン + 形式 + 見た目のテーマ) だけにして、どちらの実装でも同じものを使う。
- **投稿**: `YouTubePublisher` と `DryRunPublisher` (動画とメタデータを `runs/` に書くだけ)。本番の投稿は、Actions の `publish` ジョブで、`DRY_RUN` でないときだけ。

置き場所の案 (初期化の Issue で決める):

```
src/
  core/       型、Zod のスキーマ、設定の読み込み、実行器 (manifest・--from)
  sources/    github-search/ rss/ hn/
  select/     絞り込み・重複除外・点数
  script/     プロンプト、ScriptModel の実装 (gemini/ groq/)、検査
  speech/     voicevox/
  render/     remotion/ (Composition・部品・テーマ)、ffmpeg/ (予備)
  publish/    youtube/ dry-run/
  state/      state ブランチの読み書き
  cli.ts
scripts/      手元で一度だけ使う道具 (OAuth のリフレッシュトークンの取得など)
```

## 4. 台本の JSON スキーマ (案)

方針:

- LLM には「セリフ」と「画面の部品の選択」だけを作らせる。時刻・フレーム・声は作らせない (音声の実際の長さから後で決める)。
- 表示の文 (`text`) と読み上げの文 (`reading`) を分ける。英字の製品名 (例: "pnpm") を合成音声が字ごとに読むのを、`reading` のカタカナで直す。`reading` がなければ `text` を読む。
- 各セリフに `speaker` を持たせる。最初の版は `narrator` だけ。掛け合いにするときは、`speakers` を足し、設定で声を割り当てるだけで、スキーマは変えない。
- 横と Shorts は同じ台本から作る。Shorts に入れるセリフに `shorts: true` を付け、Shorts 専用の始めと終わりの一言を別に持つ。

```ts
const Line = z.object({
  id: z.string(),                       // "s2-l3" など。音声のファイル名にも使う
  speaker: z.string(),                  // speakers[].id のどれか
  text: z.string().min(1).max(120),     // 字幕に出す文
  reading: z.string().max(160).optional(), // 読み上げ用 (カタカナ・ひらがな)
  shorts: z.boolean().default(false),   // Shorts に入れるか
});

const Visual = z.discriminatedUnion("component", [
  z.object({ component: z.literal("title"), heading: z.string(), sub: z.string().optional() }),
  z.object({ component: z.literal("repoCard") }),        // 中身は topic.json のメタデータから描く
  z.object({ component: z.literal("articleCard") }),
  z.object({ component: z.literal("bullets"), items: z.array(z.string().max(40)).min(2).max(5) }),
  z.object({ component: z.literal("code"), language: z.string(), code: z.string().max(400) }),
  z.object({ component: z.literal("compare"), left: z.string(), right: z.string(), rows: z.array(z.tuple([z.string(), z.string(), z.string()])).max(5) }),
  z.object({ component: z.literal("stat"), value: z.string(), label: z.string() }),
]);

const Section = z.object({
  id: z.string(),
  role: z.enum(["hook", "overview", "detail", "usecase", "caveat", "summary"]),
  heading: z.string().max(30),
  visual: Visual,
  lines: z.array(Line).min(1).max(12),
});

export const Script = z.object({
  schemaVersion: z.literal(1),
  topicKey: z.string(),                 // topic.json の key と同じ
  speakers: z.array(z.object({ id: z.string(), role: z.string() })).min(1),
  sections: z.array(Section).min(3).max(8),
  shorts: z.object({
    hook: Line,                         // Shorts の最初の一言 (横には出さない)
    outro: Line,                        // 例: 「詳しくは通常の動画で」
  }).optional(),
  metadata: z.object({
    title: z.string().max(70),          // YouTube の上限は 100 字。余裕を持たせる
    summary: z.string().max(400),       // 概要欄の本文 (出典・クレジットは後で足す)
    tags: z.array(z.string().max(30)).max(15),
  }),
});
```

- 実際の値の上限 (字数) は PoC の後に決める。目安は、VOICEVOX の速さ 1.0 で 1 分 300〜350 字 (推測)、3〜5 分で 1,000〜1,700 字。
- 出典 (`sources`) は LLM に作らせない。`topic.json` の URL から、プログラムで概要欄に入れる (LLM が URL を作り違えるのを防ぐ)。
- Zod から JSON スキーマを作り、Gemini と Groq の構造化出力に渡す (Zod の版と変換の方法は、実装のときに公式のドキュメントで確かめる)。LLM の構造化出力が対応しない書き方 (`discriminatedUnion` など) は、変換の結果を見て平たくする。

検証のあとの検査 (`script.check.json` に書き、駄目なら作り直し):

1. 字数: 横の合計の字数が目安の範囲にある。`shorts: true` のセリフと `hook`・`outro` の合計が Shorts の目安 (約 250 字) 以下。
2. 原文の写し: 台本の各セリフと元の本文 (README・記事の抜粋) で、同じ文字列が 30 字以上続かない。文字の 5-gram の重なりが一定の割合 (初めは 20%) 以下 (`AGENTS.md`「本文をそのまま読み上げない」)。
3. 形: `speaker` が `speakers` にある、`id` が重ならない、`code` の部品はコードの写しを短く (400 字以下) する。
4. 言い方: 特定の個人・団体を批判する言い方を避けるよう、プロンプトで指示する。機械での判定は難しいので、人の確認 (非公開で見る) で担保する。

音声の後のタイムライン (LLM ではなく、プログラムが作る):

```ts
const Timeline = z.object({
  fps: z.literal(30),
  lines: z.array(z.object({ lineId: z.string(), audio: z.string(), startMs: z.number(), durationMs: z.number() })),
  landscape: z.object({ totalMs: z.number() }),
  shorts: z.object({ totalMs: z.number(), lineIds: z.array(z.string()) }).optional(),
});
```

- セリフの間に一定の間 (初めは 250 ms、節の境目は 600 ms) を足す。
- Shorts の合計が 58 秒を超えたら、後ろの `detail` のセリフから外す。それでも超えたら、Shorts だけ作らない (横は作る)。
- Remotion の `calculateMetadata` で、`totalMs` から Composition の長さを決める。

## 5. 題材の選び方と重複の防ぎ方

### 5.1 候補の集め方 ([ADR 0003](../adr/0003-topic-sources.md))

- **GitHub Search**: `GET /search/repositories` を 1 日数回だけ呼ぶ (認証ありで 1 分 30 回)。例:
  - `created:>{30 日前} stars:>50`、`sort=stars`、100 件
  - `pushed:>{7 日前} stars:>1000`、`sort=updated`、100 件 (古いが今動いているもの)
  - 前日のスナップショットにあり、今日の検索から外れたリポジトリは、`GET /repos/{owner}/{repo}` で数を取り直す (上限 100 件)
- **星の前日差**: 各リポジトリの `stargazers_count` をスナップショットに書き、前日との差を「伸び」にする。前日にないものは「星 ÷ 作られてからの日数」で近似する。
- **RSS**: Zenn、Qiita (人気)、はてなブックマーク (テクノロジー)、GitHub Blog・Changelog。**HN** は公式 API の top stories の上位 30 件。記事がリポジトリを指すとき (URL が `github.com/<owner>/<repo>`) は、同じ題材として GitHub の候補に寄せる。
- `github.com/trending` の HTML は取らない。

### 5.2 選び方

1. 絞り込み (ルール): リポジトリは `archived`・`fork` でない、README がある、ライセンスがある (OSI のもの)、説明が日本語か英語。記事は、本文の抜粋が取れる。設定の除外の一覧 (キーワード・owner) に当たらない。
2. 重複の除外 (§5.3)。
3. 点数: 伸び (正規化) + 新しさ + 題材の種類の釣り合い (直近 7 日と同じ種類が続いたら下げる)。
4. 上位 5 件を LLM に渡し、「日本語の開発者に解説する価値」で 1 件と理由を JSON で選ばせる。LLM が失敗したら点数の 1 位。

### 5.3 重複の防ぎ方と状態の置き場所 ([ADR 0005](../adr/0005-state-storage.md))

- 題材のキー: リポジトリは `github:<owner>/<repo>` (小文字)、記事は URL を正規化したもの (`utm_*` などを外し、末尾の `/` を揃える)、HN はリンク先の URL のキー。
- 投稿の履歴 (`history.json`: キー・日付・`runId`・動画の ID) に同じキーが**90 日以内**にあれば外す (日数は設定)。
- 状態は、このリポジトリの**孤立したブランチ `state`** に JSON で置く。
  - `stars/YYYY-MM-DD.json` (追う対象のリポジトリの星の数。30 日分を残し、古いものは消す)
  - `history.json` (投稿の履歴。消さない。1 年で数十 KB の見込み)
- `record` 段階だけが `state` に書く。書くのは投稿が成功したときと、`collect` のスナップショット (投稿が失敗しても、星のスナップショットは残す。翌日の差が取れなくなるのを防ぐ)。
- 同時に 2 つ動かないよう、ワークフローに `concurrency` を付ける。

## 6. 外部サービスと認証

| サービス | 使い道 | 認証 | 置き場所 | 注意 (制約の調査・構成の調査) |
| --- | --- | --- | --- | --- |
| Gemini API | 題材の選定、台本 | API キー | Secrets `GEMINI_API_KEY` / `.env` | `gemini-2.5-flash` は 2026-12-01 停止。3.x 系の Flash を使う。無料枠の上限の数値は AI Studio でしか見られない (未確認)。無料枠の入力は Google の改善に使われ、人が読むことがあるので、公開の情報だけを入れる |
| Groq | 台本の予備 | API キー | Secrets `GROQ_API_KEY` / `.env` | `gpt-oss-120b` は strict の JSON スキーマに対応。TPM 8K なので、入力の本文を短く切る |
| GitHub REST API | Search・リポジトリ・README | Actions の `GITHUB_TOKEN` (手元は `GITHUB_TOKEN` に読むだけの細かい権限のトークン) | 自動 / `.env` | Search は認証ありで 1 分 30 回 |
| RSS・HN API | 記事の候補 | なし | — | 本文は各サイトのもの。要約して使う |
| VOICEVOX ENGINE | 音声 | なし (同じジョブの中の service container) | — | 概要欄に `VOICEVOX:<キャラ名>`。音源の規約は「特定の個人・団体の批判」「虚偽の情報」を禁じる |
| YouTube Data API | 投稿 | OAuth 2.0 (リフレッシュトークン) | Secrets `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` / `YOUTUBE_REFRESH_TOKEN` (Environment `youtube` の中だけ) | **[ADR 0004](../adr/0004-youtube-oauth.md) で人が決める。** `privacyStatus` を省くと公開になるので、必ず `"private"` を書く |

- Secrets を使うのは、`prepare` (Gemini・Groq) と `publish` (YouTube) のジョブだけ。YouTube の Secrets は GitHub の Environment `youtube` に置き、`main` ブランチからの実行だけに許す。fork からの PR には Secrets が渡らない。
- 設定の値で秘密でないもの (`DRY_RUN`、`VF_FORMATS` など) は、Actions の Variables と `.env` に置く。`.env.example` に、名前と説明だけを書く。
- ログに Secrets を出さない。HTTP のクライアントのエラーを記録するときは、ヘッダーと URL の問い合わせを消してから書く。
- YouTube に送るメタデータ:
  - `snippet`: `title`、`description` (台本の `summary` + 出典の URL の一覧 + クレジット + AI の利用の注記 (§8))、`tags`、`categoryId` (科学と技術: `28`。実装のときに `videoCategories.list` で確かめる)、`defaultLanguage: "ja"`
  - `status`: `privacyStatus: "private"` (定数。引数で変えられない)、`selfDeclaredMadeForKids: false`、`containsSyntheticMedia` (§8 の人の決定による)
- サムネイル (`thumbnails.set`) は、チャンネルの側でカスタムのサムネが許されていないと 403 になる (制約の調査)。失敗しても投稿は成功として扱い、警告だけを出す。

## 7. Actions のワークフローの構成

`.github/workflows/` はワーカーが変えられないので、ファイルは人が作る (`AGENTS.md`)。下は設計の案。

### 7.1 `daily.yml` (毎日の実行)

```yaml
on:
  schedule:
    - cron: "17 21 * * *"   # 毎日 06:17 (日本時間)。毎時 0 分は混むので外す
  workflow_dispatch:
    inputs:
      run_id:     { required: false }
      from_stage: { required: false, type: choice, options: [collect, select, script, synth, render, upload] }
      dry_run:    { required: false, type: boolean, default: false }
concurrency: { group: daily, cancel-in-progress: false }
permissions: { contents: read }
```

| ジョブ | 中身 | Secrets | timeout-minutes (初めの値。PoC の後に直す) |
| --- | --- | --- | --- |
| `prepare` | state を読む → collect → select → script。`runs/` を artifact に | `GEMINI_API_KEY`、`GROQ_API_KEY` | 15 |
| `produce` | service container の VOICEVOX → synth → render。`runs/` を artifact に | なし | 60 |
| `publish` | upload → record (state にコミット)。`environment: youtube` | YouTube の 3 つ。`contents: write` (state への push) | 15 |
| `notify` | `if: failure()`。失敗を GitHub の Issue で知らせる | `issues: write` | 5 |

- **VOICEVOX**: `produce` ジョブの `services` に `voicevox/voicevox_engine:cpu-<版>` を置く (版は固定し、`latest` を使わない)。ポート 50021。始めに `/version` が返るまで待つ。
- **キャッシュ**: pnpm のストア (`actions/setup-node` の `cache: pnpm`)、Remotion が取る Chrome Headless Shell、日本語のフォント。VOICEVOX のイメージは service container なのでキャッシュしにくい。毎回の取得の時間を PoC で測る。
- **artifact**: `runs/<runId>/` を保持 7 日。Free の容量 500 MB に収まるよう、音声の WAV は動画の後に消すか、FLAC にする。
- **通知**: 失敗したら `gh issue create` (ラベル `pipeline-failure`、同じ日の Issue があればコメントを足す)。GitHub の Actions の失敗のメールも既定で持ち主に届く。成功したら、ジョブのサマリーに動画の ID と Studio の URL を書く。
- **OAuth の失効**: `invalid_grant` が返ったら、`notify` の Issue の本文に「リフレッシュトークンの取り直しが要る」と書く (人の作業)。
- **cron の遅れ**: GitHub の cron は遅れたり、落ちたりする (制約の調査)。翌日の実行が「前日の投稿がない」ことを見つけても、取り戻しはしない (1 日 1 本を超えて上げない)。

### 7.2 `ci.yml` (PR の確認)

`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm format:check`。外部の API を呼ばない。初期化の Issue で作る (ファイルは人)。

### 7.3 月の分数の見積もり

非公開のリポジトリの Free は月 $12 分 (Linux 2 コアで約 2,000 分)。

| 項目 | 1 日 (推測。PoC で測る) |
| --- | --- |
| 各ジョブの準備 (checkout・pnpm install・artifact) × 3 | 4〜6 分 |
| VOICEVOX のイメージの取得 | 1〜2 分 |
| 音声 (4 分ぶん) | 1〜3 分 |
| 描画: 横 4 分 1080p | 10〜30 分 |
| 描画: Shorts 60 秒 | 3〜8 分 |
| 投稿 | 1〜2 分 |
| 合計 | 20〜51 分 → 月 600〜1,530 分 |

PR の CI に月 300 分ほどを残すと、毎日の実行は **1 日 45 分 (月 1,350 分)** を上限の目安にする。

## 8. 量産コンテンツのポリシーと著作権への配慮

YouTube のスパムのポリシー (「Automated or synthetic mass-production」) はチャンネルそのものに効き、収益化のポリシー (inauthentic content) は将来の収益化に効く (制約の調査)。最初から次を作りに入れる。

- **独自の解説**: 台本のプロンプトで、「何ができるか」だけでなく「なぜ今伸びているか」「似たものとの違い」「使いどころと注意」を、自分の言葉で書かせる。`role` に `usecase` と `caveat` を入れ、毎回の台本に少なくとも 1 つずつ要る (Zod の検査で確かめる)。
- **写さない**: §4 の原文の写しの検査。README や記事を長く読み上げない、画面に長く写さない。`code` の部品は短い抜粋だけ。
- **出典**: 概要欄に、元のリポジトリ・記事の URL を必ず入れる (プログラムで足す)。
- **クレジット**: 概要欄に `VOICEVOX:<キャラ名>` (`SpeechEngine.credit` から)。BGM を使うなら、その表記も。
- **見た目の変化**: テーマ (色・背景の模様・字の配置) を数種類用意し、題材のキーのハッシュで選ぶ。節の数と部品の並びは台本で毎回変わる。BGM を使うなら、数曲から回す。全部の動画で同じ BGM・同じ画面にしない。
- **人の確認**: 非公開で上げ、持ち主が見てから公開する。LLM の誤り・言い過ぎは、ここで止める。
- **AI の利用の開示**: 人の決定 (§13)。調査では、台本の AI の利用と合成の声のナレーションは、開示の義務の例に当たらない (合成の別人の声は推測)。案:
  - (a) `containsSyntheticMedia: false`、概要欄に「台本の作成に AI を使い、音声は VOICEVOX で合成しています」と書く (推奨。現実と見分けのつかない合成はしないため、ラベルは付けず、説明で正直に書く)
  - (b) `containsSyntheticMedia: true` (開示しても、視聴の範囲と収益化には響かないと公式が書く。ただし「改変・合成の内容」のラベルが付く)
  - (c) 何も書かない (勧めない)
- **画像**: Gemini の無料枠では画像を作れない。最初の版は、テンプレートの描画 (文字・図・コード・カード) だけで作る。リポジトリの OG 画像・ロゴ・スクリーンショットを使うかは人の決定 (§13)。使うなら、引用の条件の中で小さく、出所を付ける。
- **AI の人格**: 解説役を、人の専門家のように装わせない (健康・法律・金融・政治の題材は、除外の一覧で外す)。

## 9. テストの方針

- テストの道具は初期化の Issue で決める (Vitest を推す。TS と ESM をそのまま扱え、モックが揃う)。テストはコードの隣に `*.test.ts`。
- **外部の API は呼ばない。** `fetch` を差し込めるようにし、テストでは記録した応答 (fixture) を返す。Gemini・Groq・YouTube のクライアントは、§3 のインターフェースのモックを渡す。

| 対象 | 単体で確かめること (例) |
| --- | --- |
| スキーマ | 正しい台本が通る。`speaker` の不一致、字数の超過、節の不足が落ちる。Zod から作った JSON スキーマのスナップショット |
| ソース | GitHub Search・RSS・HN の fixture から `Candidate` を作る。RSS の壊れた項目を飛ばす。HN の GitHub の URL を `github:` のキーに寄せる |
| 選定 | 90 日以内の重複を外す。星の前日差の計算。前日がないときの近似。LLM が失敗したら点数の 1 位 |
| 台本 | 予備の連鎖: 1 つ目が検証に落ちる → 作り直し → 2 つ目へ。原文の写しの検査 (30 字の一致を見つける) |
| 音声 | WAV の長さの読み取り。間の足し方。Shorts の 58 秒を超えたら外す |
| 描画 | `calculateMetadata` に当たる純粋な関数 (長さ・フレーム)。テーマの選び方が題材のキーで決まる |
| 投稿 | **メタデータに必ず `privacyStatus: "private"` が入る** (引数で何を渡しても)。概要欄に出典とクレジットが入る。`invalid_grant` を通知の種類に変える。二重の投稿をしない |
| 実行器 | `--from` で前の段階を飛ばす。入力のハッシュが変わったら作り直す |

- **通しの確認** (`local-heavy` のラベルの Issue だけ): VOICEVOX の Docker と Remotion の描画を、手元か `workflow_dispatch` の Actions で動かす。投稿は `--dry-run` か、テスト用のチャンネル (人が用意) だけ。本番のチャンネルへは人が上げる。
- 描画の見た目は自動で比べない (最初の版)。通しの確認で作った動画を人が見る。

## 10. 最初の試作 (PoC) で処理時間を測る計画

目的: Actions の非公開のランナー (2 vCPU・8 GB) で、音声と 4 分の描画が月の分数に収まるかを測り、Remotion のままか、FFmpeg 直に替えるかを決める。

- 置く物: 固定の台本 (約 1,400 字、4 分前後)、代表的なテンプレート (タイトル・カード・箇条書き・コード・字幕・簡単な出入りの動き。ぼかし・影・グラデーションは画像にしておく)
- 測る所: `workflow_dispatch` の計測用のワークフロー (`poc-bench.yml`。ファイルは人が作る) を、日を変えて 3 回
- 測る物 (各回、壁時計の時間・最大メモリ・出力の大きさ):
  1. VOICEVOX のイメージの取得と起動
  2. 音声の合成 (セリフごと、全部で)
  3. Remotion: 横 1920×1080・30fps・4 分。`concurrency` を 1・2・3 で (`npx remotion benchmark` を使う)
  4. Remotion: Shorts 1080×1920・60 秒
  5. 比べる物: FFmpeg 直 (各節の静止画を Remotion の `renderStill` で作り、FFmpeg で音声と ASS の字幕と合わせる)。横 4 分
  6. ジョブの全体の分数 (課金の分)
- 切り替えの判断 (中央値で):
  - 横 4 分の描画が **30 分以下**、かつ毎日の全体が **45 分以下** → Remotion のまま
  - 超えたら、まず軽くする (JPEG のフレーム、`concurrency`、重い CSS を画像に、動きを減らす) を試す
  - それでも超える → 描画を「Remotion の静止画 + FFmpeg 直」に替える ([ADR 0001](../adr/0001-language-and-rendering.md) の代わり B)。言語は TS のまま
  - メモリが 7 GB を超える、または描画が失敗する → 同じく替える
  - 別の道として「描画だけを公開のリポジトリに分ける (4 vCPU・無料で無制限)」があるが、コードが公開になるので人の決定 (§13)

## 11. Issue の分け方 (案)

依存の順。`L` はラベル `local-heavy`。`H` は人の作業 (`human:task`) を含む。

| # | Issue | 依存 | 受け入れ条件 (要点) | テストケースの案 |
| --- | --- | --- | --- | --- |
| 1 | **プロジェクト初期化** (H: CI の workflow とブランチ保護は人) | なし | `package.json` (pnpm・Node の版の固定)、TS の設定 (strict)、ESLint・Prettier・Vitest、scripts の `lint`/`typecheck`/`test`/`format:check` が通る。`.gitignore` から Expo・Supabase・Workers の行を外し、`runs/` を足す。`.env.example`。`ci.yml` の案を Issue に貼り、人が置く。`AGENTS.md` の Commands を確定する (人) | 空のテストが 1 件通る。`pnpm format:check` が落ちる例を確かめる |
| 2 | コアの型・台本のスキーマ・実行器 | 1 | §4 の Zod のスキーマ、`Candidate`/`Topic`/`Timeline` の型、`manifest.json`、`--from`/`--to`/`--dry-run`、設定の読み込み | §9 のスキーマと実行器の行 |
| 3 | PoC: 処理時間の計測 (L、H: 計測の workflow は人) | 1 | §10 の 1〜6 を 3 回測り、結果を ADR 0001 に追記し、Remotion か FFmpeg 直かの結論を書く | — (計測) |
| 4 | 状態の保存 (state ブランチ) | 2 | `state` の読み書き、30 日より古いスナップショットの削除、同時の書き込みの失敗の再試行 | 読み書きを一時の git リポジトリで確かめる |
| 5 | ソース: GitHub Search と星の前日差 | 2, 4 | §5.1 の検索、スナップショット、差の計算、README の取得 | §9 のソース・選定の行 |
| 6 | ソース: RSS と HN | 2 | Zenn・Qiita・はてな・GitHub Blog・HN。GitHub の URL の寄せ | 同上 |
| 7 | 選定と重複除外 | 4, 5, 6 | §5.2・§5.3。LLM での選択と、失敗のときの点数の 1 位 | 同上 |
| 8 | 台本の生成 (Gemini → Groq) と検査 | 2 | 予備の連鎖、§4 の検査、プロンプトの版を残す。モデル名を定数にし確かめた日を書く | §9 の台本の行 |
| 9 | 音声: VOICEVOX とタイムライン | 2 | `SpeechEngine` の VOICEVOX 実装、`reading`、間、Shorts の切り詰め、クレジット | §9 の音声の行。HTTP はモック |
| 10 | 描画: Remotion の横と Shorts、サムネ | 2, 3, 9 | 2 つの Composition、テーマ 3 種以上、部品 (§4 の `Visual`)、字幕、`calculateMetadata` | §9 の描画の行。通しは L |
| 11 | 投稿: YouTube と dry-run (H: Google Cloud の設定とトークンの取得は人) | 2, ADR 0004 の決定 | `privacyStatus: "private"` の固定、メタデータ、resumable upload、二重の投稿の防止、トークンを取る手元の道具 (`scripts/`) | §9 の投稿の行 |
| 12 | 毎日のワークフロー (H: workflow のファイルは人) | 4〜11 | §7.1 の案の YAML を Issue に書く。失敗の通知、artifact、Environment `youtube` | dry-run の `workflow_dispatch` で通る |
| 13 | 通しの確認 (L、H: テスト用チャンネル) | 12 | dry-run で動画ができる。テスト用のチャンネルに非公開で上がる。8 日以上続けて動き、トークンが切れない | — (実機) |

- 3 (PoC) は 2 と並べて早く始め、10 の前に結論を出す。
- 11 と 13 は、ADR 0004 が決まるまで始めない。

## 12. リスク

| リスク | 影響 | 対策 |
| --- | --- | --- |
| `privacyStatus` の指定漏れで公開になる | 確認前の動画が公開される | 定数で固定、単体テスト、投稿の直後に `videos.list` で `private` を確かめ、違えば通知 (人が直す) |
| 描画が遅く、月の分数を超える | 毎日動かせない | §10 の PoC と切り替えの判断 |
| リフレッシュトークンが失効する | 投稿が止まる | ADR 0004。`invalid_grant` の通知。8 日以上の実機の確認 |
| Gemini の無料枠の上限が分からない・変わる | 台本が作れない | 予備の連鎖 (Groq)。1 日の呼び出しを数回に抑える |
| LLM の誤り・言い過ぎ | 誤情報、音源の規約の違反 | 人の確認 (非公開)、プロンプト、出典の明記 |
| 量産のポリシーに触れる | チャンネルの停止、将来の収益化の不可 | §8 |
| cron の遅れ・落ち | その日の動画がない | 許す (1 日 1 本を超えない)。続けて落ちたら通知 |
| state ブランチの書き込みの競合 | スナップショットが抜ける | `concurrency`、push の失敗の再試行 |
| VOICEVOX の読み間違い (英字の製品名) | 聞きにくい | `reading` の欄、ユーザー辞書 (設定に置く) |
| 外部の仕様の変更 (モデルの停止・クォータ) | 動かなくなる | 定数に確かめた日を書き、失敗の通知で気づく |

## 13. 未決事項と人の決定が要る論点 (重要な順)

1. **YouTube の OAuth の方式** ([ADR 0004](../adr/0004-youtube-oauth.md)): 推奨は「External・本番・未検証・自分だけ」。Personal モードを試すかも含めて決める。
2. **声の種類と、1 人か掛け合いか**: 推奨は 1 人のナレーション (構成の調査)。VOICEVOX のどのキャラクターか (規約とクレジットを持ち主が読む)。AivisSpeech と聞き比べるか。
3. **AI の利用の開示の付け方** (§8 の a/b/c): 推奨は (a)。
4. **スクリーンショット・ロゴ・OG 画像を使うか**: 推奨は、最初の版では使わない (権利の確認を減らす)。使うなら引用の条件の中で。
5. **画像の作り方**: 推奨はテンプレートの描画だけ (無料枠で画像生成ができない)。有料の画像生成を使うかは費用の判断。
6. **描画を公開のリポジトリに分けるか**: PoC で遅いときだけの判断。推奨は、まず FFmpeg 直に替える (コードを公開しない)。
7. **BGM を使うか**: 使うなら YouTube Audio Library の曲 (Content ID の申し立てがない)。曲のファイルをリポジトリに置いてよいか。
8. **重複の除外の日数** (初め 90 日) と、題材の除外の一覧。
9. **毎日の時刻** (案: 06:17 日本時間) と、Shorts を毎日作るか。

決まっていないが、実装の中で決めてよいこと: テストの道具、ディレクトリの細部、字数の上限の値 (PoC の後)、テーマの数。

## 14. 確かめられていないこと (調査から引き継ぐ)

- Actions での処理の時間 (PoC で測る)
- Gemini の無料枠の RPM / RPD、`youtube.upload` が sensitive か restricted か
- 本番・未検証の OAuth で 7 日の制限が本当になくなるか (8 日以上の実機の確認)
- Personal モードのリフレッシュトークンの期限
- カスタムのサムネの前提 (チャンネルの確認)
- 記事の本文の取り方: RSS は要約しか持たないことが多い。記事のページの HTML を取ってよいかはサイトごとの規約による。最初の版は、記事は RSS の要約と題だけで台本を作り、足りないものは選ばない (Qiita は API v2 で本文を取れる)
