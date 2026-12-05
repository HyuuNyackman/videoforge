# 設計メモ: videoforge (最初の版)

- 状態: ゲート B の人の決定を反映 (2026-11-30)。PoC の結果で §10・§11 を追記する
- 書いた日: 2026-11-30
- 元にした調査メモ:
  - 「2026-11-30 YouTube と Google の制約」 (以下「制約の調査」)
  - 「2026-11-30 自動動画の技術の構成」 (以下「構成の調査」)
- 関係する ADR:
  - [0001 言語と描画の方式](../adr/0001-language-and-rendering.md)
  - [0002 音声の合成エンジン](../adr/0002-speech-engine.md)
  - [0003 YouTube の OAuth の方式](../adr/0003-youtube-oauth.md)
  - (題材の取得と状態の置き場所は、ADR にせず、この設計メモの §5 に書いた)

外部のサービスの値 (モデル名・クォータ・無料枠・料金) は、すべて 2026-11-30 の調査の値。実装の前に公式のページで見直し、コードでは定数か設定にまとめて、確かめた日をコメントに書く (`AGENTS.md` の決まり)。

## 1. 目的と範囲

技術ニュース (GitHub で伸びているリポジトリ、技術記事、製品の発表など) を題材に、日本語の解説動画を毎日 1 本、自動で作り、YouTube に**非公開**で上げる。持ち主が YouTube Studio で見て、公開する。費用は 0 円を目指す。

- 視聴者: 新しい技術の動きを短く知りたい日本語の開発者
- 運用者: 持ち主 1 人
- 形式: 横の通常動画 (16:9、3〜5 分) と、縦の Shorts (9:16、60 秒以下) を**毎日両方**作る。Shorts は本編の切り抜き (本編の台本の一部の節を、縦の構図で作り直したもの)
- 声: 1 人のナレーション。エンジンは VOICEVOX を既定の推奨とし、持ち主が手元で VOICEVOX と AivisSpeech を試聴してから最終の選択をする (§3.3、[ADR 0002](../adr/0002-speech-engine.md))
- 読み: 技術の用語の読みの辞書をリポジトリで持ち、エンジンのユーザー辞書に入れる (§3.4)。読みの精度を重視する
- 題材は「ソース」として差し替えられる。後から記事・製品・ニュースなど、技術以外の題材にも使える作りにする

やらないこと (最初の版): 収益化の最適化、複数のチャンネル、多言語、サムネイルの A/B テスト、公開への切り替え (人が Studio で行う。`status.publishAt` の予約公開も使わない)。

## 2. 全体の構成

生成 (台本・音声・描画) と投稿を、別のワークフローに分ける。生成は早朝に動かし、投稿は 19:00 (日本時間) ごろに動かす。

```
[generate ワークフロー: 早朝]                                          [publish ワークフロー: 19:00 ごろ]
 collect ─▶ select ─▶ script ─▶ synth ─▶ render ──▶ 生成物 (artifact) ──▶ upload ─▶ record
 (Source)   (重複除外)  (LLM+Zod) (VOICEVOX) (Remotion)   横・Shorts・メタデータ     (YouTube)  (履歴)
    │           ▲                                                                       │
    └───────────┴──────────── state ブランチ (星のスナップショット・投稿の履歴) ◀──────────────┘
```

段階 (stage) は 7 つ。どれも「前の段階の出力ファイルを読み、自分の出力ファイルを書く」処理にする。段階の間はファイル (JSON・WAV・MP4) だけで受け渡す。

| 段階 | 入力 | 出力 (実行のディレクトリ `runs/<runId>/` の下) | 外部 |
| --- | --- | --- | --- |
| collect | 設定 (`sources`)、前日の星のスナップショット | `candidates.json` (`Candidate[]`)、`stars-snapshot.json` | GitHub API、RSS、HN API |
| select | `candidates.json`、投稿の履歴、除外の一覧 | `topic.json` (`Topic`、本文の抜粋つき) | GitHub API (README)、LLM (任意) |
| script | `topic.json` | `script.json` (`Script`)、`script.check.json` (検査の結果) | Gemini → Groq |
| synth | `script.json` | `render-input/audio/<lineId>.wav`、`render-input/render-input.json` (§3.1) | VOICEVOX ENGINE |
| render | `render-input/` だけ | `out/landscape.mp4`、`out/shorts.mp4`、`out/thumbnail.png` | なし |
| upload | `out/`、`publish.json` (タイトル・概要欄・タグ) | `upload.json` (形式ごとの動画の ID) | YouTube Data API |
| record | `stars-snapshot.json`、`topic.json`、`upload.json` | state ブランチへのコミット | GitHub (git push) |

`runId` は `YYYYMMDD-<短いハッシュ>` (日本時間の日付 + 題材のキーのハッシュ)。`runs/` は `.gitignore` に入れる。`publish.json` は script の段階の後にプログラムで作る (台本の `metadata` + 出典 + クレジット + AI の注記。§6.2)。

### 2.1 途中から再実行できる作り

- 各段階は、出力ファイルと一緒に `runs/<runId>/manifest.json` に「段階・入力のハッシュ・出力のパス・終わった時刻」を書く。
- 実行器は `--from <stage>` と `--to <stage>` を受け取る。指定がなければ、manifest で「入力のハッシュが同じで出力がある」段階を飛ばす。
- CLI の例 (予定):
  - `pnpm vf generate` (collect〜render)
  - `pnpm vf generate --from synth --run-id 20261201-ab12` (台本を直して、音声から作り直す)
  - `pnpm vf generate --to script` (台本まで。LLM の試行)
  - `pnpm vf render --input runs/<runId>/render-input --out runs/<runId>/out` (描画だけ。§3.1)
  - `pnpm vf publish --run-id <runId> [--dry-run]` (upload と record)
- Actions では、失敗したジョブだけを「Re-run failed jobs」でやり直せる。別の実行の続きは、`workflow_dispatch` の入力 `run_id` と `from_stage` で、前の実行の artifact を取ってから始める。
- **upload は二重に投稿しない。** upload の前に `upload.json` と state の投稿の履歴を見て、同じ `runId` と形式で動画の ID があれば飛ばす。再開可能なアップロード (resumable upload) の途中の失敗は、同じセッションの URL で続きを送る。投稿の直後に `upload.json` を artifact に書く (記録の前に落ちても、どこまで上がったか分かるように)。

### 2.2 生成と投稿の分け方

| | generate | publish |
| --- | --- | --- |
| 起動 | cron `7 8 * * *` (UTC) = 毎日 17:07 (日本時間。LLM の混む夜を避ける)。手動 (`workflow_dispatch`) も可 | cron `47 9 * * *` (UTC) = 毎日 18:47 (日本時間)。cron の遅れを見込み、19:00 ごろに上がるよう少し早める。手動も可 |
| 中身 | collect〜render。生成物を artifact `video-<runId>` (保持 3 日) に置く | その日の生成物を取り、横 → Shorts の順に非公開で上げ、履歴を記録 |
| Secrets | `GEMINI_API_KEY`、`ANTHROPIC_API_KEY`、`GROQ_API_KEY` | YouTube の 3 つ (Environment `youtube`) |

- **受け渡し**: publish は、GitHub の API で「generate のワークフローの、今日 (日本時間) の成功した実行」を探し、その artifact を取る (`actions/download-artifact` の `run-id` と `github-token`。publish のジョブに `actions: read` を付ける)。描画を公開のリポジトリに分けるとき (§9) は、受け渡しを Cloudflare R2 に替える。
- **生成が 19:00 に間に合わないとき**:
  - generate が失敗したら、その時点で通知する (§7.4)。持ち主は 19:00 までに generate をやり直せる。
  - publish の時点で今日の成功した生成物がなければ、何も上げずに通知して終わる。
  - 遅れて生成が終わったら、持ち主が publish を手動で動かす (`run_id` を指定)。前の日の残りを自動で上げることはしない (1 日 1 本 + Shorts 1 本を超えない)。
- **同じ動画を重ねない**: 同じ `runId` が履歴にあれば、publish は上げない (§2.1)。
- 予約公開 (`status.publishAt` で 19:00 に自動で公開する) は、「公開は人が行う」の決まりに反するので使わない (§14 に将来の選択肢として残す)。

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

// 音声の合成エンジン。本番のパイプラインと声の試聴の道具 (§3.3) で同じものを使う
interface SpeechEngine {
  id: string; // "voicevox" | "aivisspeech" (どちらも VOICEVOX 互換のアダプター 1 つで実装)
  health(): Promise<{ ok: boolean; version?: string }>;
  listVoices(): Promise<VoiceInfo[]>; // 話者・スタイルの一覧 (名前・ID・ライセンスの種類)
  getUserDict(): Promise<PronunciationEntry[]>; // 今のユーザー辞書 (試聴の道具が退避に使う)
  replaceUserDict(entries: PronunciationEntry[]): Promise<void>; // ユーザー辞書を丸ごと入れ替える (§3.4)
  synthesize(req: { text: string; voice: VoiceRef; speed?: number }): Promise<{ wav: Uint8Array; durationMs: number }>;
  credit(voice: VoiceRef): string | null; // 概要欄に入れる表記 (例: "VOICEVOX:<キャラ名>")。要らなければ null
}

// 描画。入力は render-input のディレクトリだけ (§3.1)
interface Renderer {
  id: string; // "remotion" | "ffmpeg"
  render(input: RenderInput, format: "landscape" | "shorts", outPath: string): Promise<void>;
  renderThumbnail(input: RenderInput, outPath: string): Promise<void>;
}

// 投稿。YouTube の実装は privacyStatus を "private" に固定し、引数で変えられない
interface Publisher {
  id: string; // "youtube" | "dry-run"
  upload(video: VideoFile, meta: VideoMetadata): Promise<{ videoId: string }>;
}
```

- **ソース**: GitHub Search (+ 星の前日差)、RSS、HN の 3 つから始める (§5)。`Candidate` に `kind` (`repo` / `article` / `product` / `news`) を持たせ、描画の部品 (リポジトリのカード、記事のカード) を `kind` と台本の `visual` で選ぶ。
- **台本の LLM**: `ScriptModel` を並べた「予備の連鎖」で呼ぶ。各モデルは 1 回ずつだけ試し、失敗か検証の失敗なら次へ回る。順は Gemini 4 Hydrogen → Gemini 3.8 Flash → Claude Haiku 5.5。モデル名は設定。詳細は [ADR 0005](../adr/0005-llm-order-claude-fallback.md)。
- **音声**: 既定は VOICEVOX ENGINE の HTTP API ([ADR 0002](../adr/0002-speech-engine.md))。VOICEVOX と AivisSpeech は API が互換なので、1 つの「VOICEVOX 互換」のアダプターを、ベースの URL・クレジットの規則を変えて使う。読みは §3.4 の辞書で直す。台本の `speaker` から声 (エンジン・話者・スタイル) への対応は設定に置き、LLM には声を選ばせない。エンジンと声は、§3.3 の道具で持ち主が試聴してから選ぶ (§14)。
- **描画**: Remotion ([ADR 0001](../adr/0001-language-and-rendering.md))。PoC で遅ければ「Remotion の静止画 + FFmpeg 直」の `Renderer` に替える (§11)。
- **投稿**: `YouTubePublisher` と `DryRunPublisher` (動画とメタデータを `runs/` に書くだけ)。本番の投稿は publish のワークフローで、`DRY_RUN` でないときだけ。

### 3.1 描画の切り離し (必須)

描画の段階は、**入力 (`render-input/`) と出力 (mp4・png) だけで、ほかのコード・設定・秘密情報・ネットワークなしに動く**作りにする。描画を別のリポジトリに分けるか (§9) は PoC の後で決めるが、分けられる作りは最初から守る。

- `render-input/` の中身:
  - `render-input.json`: 描画に要るものを全部持つ (`RenderInput`)。セリフの字幕の文、節の見出しと `visual` の部品とその中身、題材のカードに出す文字 (リポジトリ名・説明・星の数など)、テーマ、タイムライン (横と Shorts の各セリフの開始と長さ)、BGM の指定 (既定は無し)、効果音の音量 (`sfx`。設定で切れる)
  - `audio/<lineId>.wav`: セリフごとの音声
  - (BGM を使うときだけ) `bgm/<file>`
- 描画のコードは `src/render/` に置き、`src/render/` から他のディレクトリを import しない (lint のルールで確かめる)。共有するのは `RenderInput` の Zod のスキーマだけ (`src/render/schema.ts` に置き、他から import する向きにする)。
- フォントとテーマの素材は `src/render/` の中に持つ。
- 外部の画像を取りに行かない (§8: スクリーンショット・ロゴ・OG 画像を使わない)。

### 3.2 置き場所の案 (初期化の Issue で決める)

```
src/
  core/       型、設定の読み込み、実行器 (manifest・--from)
  sources/    github-search/ rss/ hn/
  select/     絞り込み・重複除外・点数
  script/     プロンプト、ScriptModel の実装 (gemini/ groq/)、検査
  speech/     voicevox-compatible/ (VOICEVOX・AivisSpeech)、読みの辞書の読み込みと登録、タイムラインの計算、render-input の組み立て
  render/     schema.ts、remotion/ (Composition・部品・テーマ)、ffmpeg/ (予備)。他を import しない
  publish/    youtube/ dry-run/、publish.json の組み立て
  state/      state ブランチの読み書き
  cli.ts
config/
  exclude.json        除外の一覧 (初めは空)
  pronunciation.json  技術の用語の読みの辞書 (§3.4)
scripts/      手元で一度だけ使う道具 (OAuth のリフレッシュトークンの取得など)
fixtures/
  audition/   試聴用の決まった台本 (§3.3)
```

### 3.3 声の試聴の道具

持ち主が手元の PC で、どの TTS のどの声を使うかを聞き比べて決めるための CLI。音声のアダプターは `src/speech/` のものをそのまま使い、本番と試聴で同じ合成の結果になるようにする。

- **対象のエンジン**: VOICEVOX ENGINE と AivisSpeech Engine の 2 つ。どちらも VOICEVOX 互換の API なので、アダプターは 1 つで足りる。Style-Bert-VITS2 系の声は、AivisSpeech に AIVM / AIVMX のモデルを入れて試す。Gemini TTS は対象にしない ([ADR 0002](../adr/0002-speech-engine.md) の Alternatives)。
- **エンジンの起動** (どちらでもよい。CLI は URL で受け取る):
  - Docker: `docker run --rm -p 50021:50021 voicevox/voicevox_engine:cpu-<版>`、`docker run --rm -p 10101:10101 ghcr.io/aivis-project/aivisspeech-engine:cpu-<版>`。版は本番と同じ値を設定から使う。
  - ローカルのアプリ: VOICEVOX・AivisSpeech のアプリを起動すると、同じポート (50021・10101) でエンジンが動く。
  - 既定の URL は `http://127.0.0.1:50021` と `http://127.0.0.1:10101`。`--voicevox-url` などで変えられる。始めに `health()` を呼び、動いていなければ起動の手順を表示して止まる。
  - AivisSpeech の声のモデルは、アプリかエンジンの API で持ち主が入れる (道具は入れない)。
- **コマンド** (予定):
  - `pnpm vf voices list [--engine voicevox|aivisspeech]`: `listVoices()` の結果 (`GET /speakers`) を、エンジン・話者・スタイル・ID・ライセンスの種類 (分かるもの) の表で出す。
  - `pnpm vf voices audition --engines voicevox,aivisspeech --voices <ID の並び | all> [--text "..." | --script fixtures/audition/default.json] [--dict on|off|both] [--speed 1.0] [--repeat 3] --out audition/<日時>/`
  - `pnpm vf voices say "<文>" --engine voicevox --voice <ID> [--dict both]`: 辞書を直しながら 1 文だけ確かめる
- **決まった台本**: `fixtures/audition/default.json` に、技術解説の典型の文を 5〜8 つ (英字の略語・製品名・数字・版の番号・カタカナ語・長い文・疑問の文を含む) を置く。辞書にある語を多く含める。任意の文は `--text` で渡す。
- **辞書あり・なしの聞き比べ** (`--dict`、既定は `both`): `on` は §3.4 の辞書を入れて合成、`off` は空のユーザー辞書で合成する。道具は始めに今のユーザー辞書を `getUserDict()` で退避し、終わったら (途中で失敗しても) 元に戻す。手元のアプリで持ち主が登録した辞書を消さないため。
- **出力** (`audition/` は `.gitignore` に入れる):
  - `<engine>__<話者名>-<スタイル名>__<ID>__<文の ID>__<dict|nodict>.wav` (ファイル名に使えない文字は `_` に替える)
  - `results.csv`: エンジン・話者・スタイル・ID・文の ID・辞書の有無・字数・音声の秒数・合成の秒数・RTF
  - `index.html`: 文ごとに声を並べ、辞書あり・なしを隣に置いた表と、`<audio>` の再生の部品。各文の下に、その文に効いた辞書の語を出す。ブラウザで開いて聞き比べる
- **速さの計測 (RTF)**: RTF = 合成にかかった秒数 ÷ できた音声の秒数 (小さいほど速い)。各エンジンの最初の 1 回は温めとして数えない。`--repeat` の回数だけ合成して中央値を出す。手元の PC の CPU の名前とコア数を `results.csv` の先頭に書く。Actions の上の速さは別に PoC (§11) で測る。
- **選んだ後**: 持ち主が選んだエンジン・声を設定 (`speech.engine`・`speech.voices.narrator`) に書く。エンジンが VOICEVOX 以外なら、`produce` ジョブの service container を替える。

選ぶこと自体は、道具の Issue とは別の、人の決定の項目にする (§12)。

### 3.4 読みの辞書

合成音声は、英語の略語や製品名を字ごとに読んだり、誤った読みにしたりする。持ち主は読みの精度を重視するので、読みを 3 つの層で直す。

1. **リポジトリの辞書** (`config/pronunciation.json`): 人が確かめた読み。いちばん強い。
2. **LLM の読みの案**: 台本ごとに、辞書にない読みにくい語の読みを LLM に出させる。その回だけ使い、報告する。
3. **未登録の語の報告**: どちらにもない英字の語を見つけて報告する。

#### 辞書のファイル

```json
{
  "version": 1,
  "entries": [
    { "surface": "pnpm", "reading": "ピーエヌピーエム", "accentType": 0 },
    { "surface": "Remotion", "reading": "リモーション", "accentType": 3, "wordType": "PROPER_NOUN" },
    { "surface": "CLI", "reading": "シーエルアイ", "accentType": 0 },
    { "surface": "Node.js", "reading": "ノードジェーエス", "accentType": 0, "mode": "replace" }
  ]
}
```

- `surface` (表記)、`reading` (読み。カタカナだけ)、`accentType` (アクセントの型。アクセントの核のモーラの位置、0 は平板)、`wordType` (品詞。既定は固有名詞)、`priority` (優先度。既定 5)、`mode` (`dict` か `replace`。既定は `dict`)。
- Zod で検証する: 読みがカタカナと長音だけ、`accentType` が 0 から読みのモーラ数まで、表記の重なり (大文字・小文字を区別しない) がない。ファイルは表記の順に並べ、差分を読みやすくする。
- `mode: "replace"`: 記号を含む表記 (`Node.js`・`C++` など) で、エンジンの辞書が当たらないとき、合成の前に文の中の表記を読みに置き換える。アクセントは指定できない。

#### エンジンへの入れ方

- VOICEVOX ENGINE と AivisSpeech Engine は、どちらもユーザー辞書の HTTP API (一覧・語の追加・更新・削除・まとめての取り込み) を持つ。項目の名前、アクセントの型の数え方、表記の正規化 (全角への変換、大文字・小文字) は、実装のときに使う版の `/docs` で確かめる。
- `replaceUserDict()` は、辞書の `mode: "dict"` の語を、エンジンのユーザー辞書に丸ごと入れる (前の語は消す)。
- 本番 (Actions): 毎回新しいコンテナなので、synth の段階の始めに毎回入れる。その回の LLM の読みの案 (辞書にない語だけ) も一緒に入れる。
- 手元: 試聴の道具は、退避 → 入れる → 合成 → 戻す (§3.3)。
- エンジンを替えても、辞書のファイルはそのまま使う。

#### 台本の生成での流れ

1. プロンプトに、題材の本文と台本に出そうな語のうち、辞書にある語の表記の一覧を渡す (その語の読みは LLM に作らせない)。
2. LLM は台本と一緒に、`pronunciations` (辞書にない、読みにくい語: 英語の略語・製品名・難しい漢字) の表記と読みを出す (§4)。
3. 検査: 読みがカタカナでないもの、表記が台本に出てこないものは捨てる。辞書と表記が重なるものは辞書を使う。
4. 未登録の語を探す: 台本の文の英字の語 (`[A-Za-z][A-Za-z0-9.+#-]*`) のうち、辞書にも LLM の案にもないもの。
5. `runs/<runId>/pronunciation-report.json` に、LLM の案と未登録の語 (出た回数つき) を書き、ジョブのサマリーに出す。
6. 辞書に足すのは PR で行う。`pnpm vf dict suggest --run-id <runId>` が、報告から辞書の項目の下書き (アクセントは仮) を出す。持ち主が `voices say --dict both` で聞いて確かめてから入れる。辞書を自動でコミットしない。

初めの辞書には、よく出る技術の用語 (言語・ランタイム・パッケージの管理・クラウド・略語など、50〜100 語) を入れる。

## 4. 台本の JSON スキーマ (案)

方針:

- LLM には「セリフ」と「画面の部品の選択」だけを作らせる。時刻・フレーム・声は作らせない (音声の実際の長さから後で決める)。
- セリフは表示の文 (`text`) を 1 つだけ持ち、読みは §3.4 の辞書と、台本の `pronunciations` (辞書にない語の読みの案) で直す。セリフごとに読みの文を別に持たない (字幕と音声がずれないように)。
- 各セリフに `speaker` を持たせる。最初の版は `narrator` だけ。掛け合いにするときは、`speakers` を足し、設定で声を割り当てるだけで、スキーマは変えない。
- **Shorts は本編の切り抜き**。本編の節から、続いた 1〜2 節を `shorts.sectionIds` で選ばせる。Shorts 専用の始めの一言 (`hook`) と終わりの一言 (`outro`) だけを足す。画面は同じ `visual` を縦の構図で描き直す。

```ts
const Line = z.object({
  id: z.string(),                          // "s2-l3" など。音声のファイル名にも使う
  speaker: z.string(),                     // speakers[].id のどれか
  text: z.string().min(1).max(120),        // 字幕に出す文。音声もこの文から作る
});

const Visual = z.discriminatedUnion("component", [
  z.object({ component: z.literal("title"), heading: z.string(), sub: z.string().optional() }),
  z.object({ component: z.literal("repoCard") }),        // 中身は topic.json のメタデータの文字から描く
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
  topicKey: z.string(),                    // topic.json の key と同じ
  speakers: z.array(z.object({ id: z.string(), role: z.string() })).min(1),
  sections: z.array(Section).min(3).max(8),
  pronunciations: z.array(z.object({       // 辞書にない、読みにくい語の読みの案 (§3.4)
    surface: z.string(),
    reading: z.string(),                   // カタカナ
  })).max(30),
  shorts: z.object({
    sectionIds: z.array(z.string()).min(1).max(2), // 本編の節。続いたものを選ぶ
    hook: Line,                            // Shorts の最初の一言 (本編には出さない)
    outro: Line,                           // 例: 「詳しくは本編で」
  }),
  metadata: z.object({
    title: z.string().max(70),             // YouTube の上限は 100 字。余裕を持たせる
    shortsTitle: z.string().max(70),
    summary: z.string().max(400),          // 概要欄の本文 (出典・クレジット・注記は後で足す)
    tags: z.array(z.string().max(30)).max(15),
  }),
});
```

- 字数の上限の値は PoC の後に決める。目安は、VOICEVOX の速さ 1.0 で 1 分 300〜350 字 (推測)、本編の 3〜5 分で 1,000〜1,700 字、Shorts で約 250 字。
- 出典 (`sources`) は LLM に作らせない。`topic.json` の URL から、プログラムで概要欄に入れる (LLM が URL を作り違えるのを防ぐ)。
- Zod から JSON スキーマを作り、Gemini と Groq の構造化出力に渡す (Zod の版と変換の方法は、実装のときに公式のドキュメントで確かめる)。構造化出力が対応しない書き方 (`discriminatedUnion` など) は、変換の結果を見て平たくする。

検証のあとの検査 (`script.check.json` に書き、駄目なら作り直し):

1. 字数: 本編の合計の字数が目安の範囲にある。`shorts.sectionIds` の節のセリフと `hook`・`outro` の合計が Shorts の目安以下。
2. 原文の写し: 台本の各セリフと元の本文 (README・記事の抜粋) で、同じ文字列が 30 字以上続かない。文字の 5-gram の重なりが一定の割合 (初めは 20%) 以下 (`AGENTS.md`「本文をそのまま読み上げない」)。重なりの率は、第三者の文章 (記事・README など) だけを分母にし、英数字の語 (数字・製品名・技術用語) は数えない。持ち主のメモの本文は、30 字の連続一致だけで見る。
3. 形: `pronunciations` の読みがカタカナで、表記が台本に出てくる (違うものは捨てて報告)。`speaker` が `speakers` にある、`id` が重ならない、`shorts.sectionIds` が本編にあって続いている、`role` に `usecase` と `caveat` が 1 つ以上ずつある (§8)。
4. 言い方: 特定の個人・団体を批判する言い方を避けるよう、プロンプトで指示する。機械での判定は難しいので、持ち主の確認 (非公開で見る) で止める。

### 4.1 タイムラインと、Shorts の音声の使い回し

タイムラインは LLM ではなく、プログラムが音声の長さから作り、`render-input.json` に入れる。

- セリフの間に一定の間 (初めは 250 ms、節の境目は 600 ms) を足す。
- **Shorts の音声は、本編のセリフの WAV をそのまま使い回す。** 合成し直すのは `hook` と `outro` の 2 つだけ。Shorts のタイムラインは、選んだ節のセリフの長さから 0 秒始まりで組み直す (間は本編より短くしてよい)。セリフごとに WAV を分けて持つので、本編の音声を切り出す処理は要らない。
- Shorts の合計が 58 秒を超えたら、選んだ節の後ろのセリフから外す。外すと 1 節に 1 セリフも残らないときは、その日の Shorts を作らず通知する (本編は作る)。
- Remotion の `calculateMetadata` で、タイムラインの合計から Composition の長さを決める。

## 5. 題材の選び方と重複の防ぎ方

### 5.1 取得の方法 (決定)

GitHub の Trending には公式の API がない。HTML のスクレイピングで得た情報を使ってよいのは、GitHub の規約 (Acceptable Use Policies) では研究とアーカイブの目的だけと読める (構成の調査)。そこで次のように決めた。

- 題材の取得は `Source` のインターフェースの実装にし、後ろの段階は共通にする。
- 最初の版のソースは 3 つ:
  1. **GitHub Search API** と、自分で記録した**星の数の前日差**で、Trending を近似する。
  2. **RSS**: Zenn、Qiita (人気)、はてなブックマーク (テクノロジー)、GitHub Blog・Changelog。
  3. **Hacker News の公式 API** (top stories の上位 30 件)。
- `github.com/trending` などの HTML は取らない。第三者がスクレイピングした trending の API も使わない (OSS Insight の trends API は 2026-03-01 から使えないと返す)。
- 記事の本文は、RSS の要約と、公式の API・フィードで取れるもの (Qiita API v2、GitHub の README、GitHub Blog のフィードの全文) に加えて、選んだ 1 件の記事のページ (HTML) を、下の決まりをすべて満たすときだけ取る ([ADR 0004](../adr/0004-article-page-fetch.md))。
  - 対象は、Zenn の記事のページと、はてなブックマーク・Hacker News のリンク先のページ。はてな・HN のページそのもの、Qiita のページ (API だけ)、GitHub のページ、サイトの内部の API (`/api/...`) は取らない。
  - robots.txt は RFC 9309 に従う。User-agent の一致は大文字小文字を区別せず、合うグループがなければ `*` を使う。robots.txt が 4xx なら制限なし、5xx・届かないときは全部禁止とみなす。`Crawl-delay` は守り、設定の上限 (`maxCrawlDelaySec`) を超えるサイトは取らない。
  - `ChatGPT-User`・`Claude-User`・`Perplexity-User`・`GPTBot`・`ClaudeBot`・`Google-Extended`・`CCBot` のどれかのグループが記事の URL を禁じていれば取らない (一覧は `config/article-page.json` の `aiCrawlers`)。
  - AI の利用の意思表示があれば取らない: robots.txt の `Content-Usage` (IETF aipref の草案) と HTTP ヘッダーの `Content-Usage` で `ai-use=n`、robots.txt の `Content-Signal` (Cloudflare の Content Signals Policy) で `ai-input=no`、`X-Robots-Tag`・meta robots の `noai`、TDMRep の `tdm-reservation: 1` (ヘッダー・meta)。
  - 大手の報道のサイトは、規約で AI への利用を禁じる例が多いので、ドメインの一覧 (`denyDomains`) に入れて取らない。
  - 取るのは選んだ 1 件だけ。robots.txt 1 回とページ 1 回 (失敗は 1 回だけやり直す。同じホスト内の転送は 2 回まで追い、転送先にも決まりを当てる)。User-Agent は他の取得と同じ名乗りで、ブラウザのふりをしない。待ちの上限は `articleBody.timeoutMs`。
  - 本文の抜き出しは Mozilla Readability (`@mozilla/readability` 0.6.0、Apache-2.0) と `linkedom` 0.18.15 (ISC) で行い、そのあと本文の文字だけにする。
  - 本文の扱いは、これまでの本文と同じ。保存せず、archive・ログ・成果物に出さず、写しの検査を当て、上限で切り、取れなければ要約で続ける。取らなかったときは、ログに決まりの名前だけを出す (URL は出さない)。

採らなかった案: Trending のスクレイピング (規約に合わない)、第三者の trending の API (元がスクレイピングか、取り込みが止まっている)、GH Archive (星のイベントから正確な伸びを出せる可能性があるが、2026 年のイベントの欠けが未確認。将来の候補)、記事のページの HTML を決まりなしで取ること (サイトごとの規約の確認が要る。決まりを満たすときだけ取る形にした)。

弱み: Search の条件から外れた「古くて急に伸びたリポジトリ」は拾いにくい (HN・はてなの記事が指すリポジトリを寄せて補う)。本物の Trending と順位が違う。RSS の要約だけの記事は台本が薄くなるので、選定で外す。

### 5.2 候補の集め方

- **GitHub Search**: `GET /search/repositories` を 1 日数回だけ呼ぶ (認証ありで 1 分 30 回、1 回 100 件、合計 1,000 件まで)。例:
  - `created:>{30 日前} stars:>50`、`sort=stars`、100 件
  - `pushed:>{7 日前} stars:>1000`、`sort=updated`、100 件 (古いが今動いているもの)
  - 前日のスナップショットにあり、今日の検索から外れたリポジトリは、`GET /repos/{owner}/{repo}` で数を取り直す (上限 100 件)
- **星の前日差**: 各リポジトリの `stargazers_count` をスナップショットに書き、前日との差を「伸び」にする。前日にないもの (初日を含む) は「星 ÷ 作られてからの日数」で近似する。
- **RSS・HN**: 記事がリポジトリを指すとき (URL が `github.com/<owner>/<repo>`) は、同じ題材として GitHub の候補に寄せる。RSS の壊れた項目は飛ばし、ソースが続けて空なら通知する。

### 5.3 選び方

1. 絞り込み (ルール): リポジトリは `archived`・`fork` でない、README がある、ライセンスがある (OSI のもの)。記事は、本文の抜粋が取れる。`config/exclude.json` (キーワード・owner・ドメイン。初めは空) に当たらない。
2. 重複の除外 (§5.4)。
3. 点数: 伸び (正規化) + 新しさ + 題材の種類の釣り合い (直近 7 日と同じ種類が続いたら下げる)。
4. 上位 5 件を LLM に渡し、「日本語の開発者に解説する価値」で 1 件と理由を JSON で選ばせる。LLM が失敗したら点数の 1 位。

### 5.4 重複の防ぎ方

- 題材のキー: リポジトリは `github:<owner>/<repo>` (小文字)、記事は URL を正規化したもの (`utm_*` などを外し、末尾の `/` を揃える)、HN はリンク先の URL のキー。
- 投稿の履歴に同じキーが **90 日以内** にあれば外す (日数は設定の値)。
- 履歴には、generate で選んだ時点で `selected`、publish で上げた時点で `published` を書く。重複の判定は、`published` の 90 日と、`selected` の直近 3 日 (投稿の前の題材を翌日にまた選ばないため) を見る。

### 5.5 状態の置き場所 (決定)

前の日までの情報 (星のスナップショット、投稿の履歴) は、このリポジトリの**孤立したブランチ `state`** に JSON で置く。

- `stars/YYYY-MM-DD.json`: 追う対象のリポジトリの星の数。30 日分を残し、古いものは消す。
- `history.json`: 題材のキー・状態 (`selected` / `published`)・日付・`runId`・動画の ID。消さない (1 年で数十 KB の見込み)。
- 書くのは generate (スナップショットと `selected`) と publish (`published`) の最後の段階だけ。`GITHUB_TOKEN` に `contents: write` を、そのジョブだけに付ける。`GITHUB_TOKEN` での push は、別のワークフローを起こさない。
- 読むときは `git fetch --depth=1 origin state`。初回はブランチがないので作る。
- 2 つのワークフローが同時に書かないよう、書くジョブに共通の `concurrency` のグループ (`state-writer`) を付け、push が競合したら取り直して再試行する。
- `state` ブランチは、`develop` と `main` のブランチ保護の対象にしない。人もエージェントも手で書かない。
- 投稿が失敗しても、星のスナップショットは残す (翌日の差が取れなくなるのを防ぐ)。

採らなかった案: Actions のキャッシュ (7 日使わないと消え、10 GB を超えると古いものから消える。キーを書き換えられない)、Actions の artifact (保持は最長 90 日、容量を食う、前の実行の artifact を探す手間)、Cloudflare R2 (アカウントとキーが増える。生成物を長く残すときや §9 で使う)、Issue・Gist (形が自由すぎて直しにくい)。

弱み: コミットが毎日 2 つずつ `state` に積もる (1 年で数 MB の見込み。重くなったら履歴を切り詰める)。記録が失敗すると翌日に同じ題材を選びうるので、記録の失敗は通知し、YouTube の動画の一覧と見比べて人が直せるようにする。

## 6. 外部サービスと認証

| サービス | 使い道 | 認証 | 置き場所 | 注意 |
| --- | --- | --- | --- | --- |
| Gemini API | 題材の選定、台本 | API キー | Secrets `GEMINI_API_KEY` / `.env` | `gemini-2.5-flash` は 2026-12-01 停止。3.x 系の Flash を使う。無料枠の上限の数値は AI Studio でしか見られない (未確認)。無料枠の入力は Google の製品の改善に使われるので、公開の情報だけを入れる |
| Groq | 台本の予備 | API キー | Secrets `GROQ_API_KEY` / `.env` | `gpt-oss-120b` は strict の JSON スキーマに対応。TPM 8K なので、入力の本文を短く切る |
| GitHub REST API | Search・リポジトリ・README・artifact の取得 | Actions の `GITHUB_TOKEN` (手元は読むだけの細かい権限のトークン) | 自動 / `.env` | Search は認証ありで 1 分 30 回 |
| RSS・HN API | 記事の候補 | なし | — | 本文は各サイトのもの。要約して使う |
| VOICEVOX ENGINE (既定) | 音声 | なし (同じジョブの service container) | — | 概要欄に `VOICEVOX:<キャラ名>`。音源の規約は「特定の個人・団体の批判」「虚偽の情報」を禁じる |
| AivisSpeech Engine (試聴の対象) | 音声 | なし | — | 試聴の後に選んだときだけ本番で使う。クレジットの要否は声のモデルのライセンスごと |
| YouTube Data API | 投稿 | OAuth 2.0 のリフレッシュトークン ([ADR 0003](../adr/0003-youtube-oauth.md)) | Secrets `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` / `YOUTUBE_REFRESH_TOKEN` | `privacyStatus` を省くと公開になるので、必ず `"private"` を書く |

### 6.1 秘密情報の置き場所

- API キー・OAuth のクライアントの情報・リフレッシュトークンは、GitHub の Secrets と手元の `.env` にだけ置く。
- Gemini・Groq のキーは generate のジョブにだけ渡す。YouTube の 3 つは Environment `youtube` に置き、`main` ブランチから動く publish のジョブにだけ渡す。fork からの PR には Secrets が渡らない。
- 秘密でない設定 (`DRY_RUN`、`VF_FORMATS` など) は、Actions の Variables と `.env` に置く。`.env.example` に、名前と説明だけを書く。
- HTTP のエラーを記録するときは、ヘッダーと URL の問い合わせの部分を消してから書く。

### 6.2 YouTube に送るメタデータ

- `snippet`:
  - `title` (横は `metadata.title`、Shorts は `metadata.shortsTitle`)
  - `description`: 台本の `summary` + 出典の URL の一覧 + `VOICEVOX:<キャラ名>` + AI の注記 (§8)。Shorts には本編の動画の URL も足す (本編を先に上げ、その ID を使う)
  - `tags`、`categoryId` (科学と技術: `28`。実装のときに `videoCategories.list` で確かめる)、`defaultLanguage: "ja"`
- `status`:
  - `privacyStatus: "private"` (定数。引数で変えられない。`publishAt` は送らない)
  - `selfDeclaredMadeForKids: false`
  - `containsSyntheticMedia`: 設定の値 (既定 `false`。§8)
- 投稿の直後に `videos.list` で `privacyStatus` が `private` であることを確かめ、違えば通知する。
- サムネイル (`thumbnails.set`) は、チャンネルの側でカスタムのサムネが許されていないと 403 になる (制約の調査)。失敗しても投稿は成功として扱い、警告だけを出す。

## 7. Actions のワークフローの構成

`.github/workflows/` はワーカーが変えられないので、ファイルは人が作る (`AGENTS.md`)。下は設計の案。

### 7.1 `generate.yml`

```yaml
on:
  schedule:
    - cron: "7 8 * * *"   # 毎日 17:07 (日本時間)。毎時 0 分は混むので外す
  workflow_dispatch:
    inputs:
      run_id:     { required: false }
      from_stage: { required: false, type: choice, options: [collect, select, script, synth, render] }
concurrency: { group: generate, cancel-in-progress: false }
permissions: { contents: read }
```

| ジョブ | 中身 | Secrets・権限 | timeout-minutes (初めの値。PoC の後に直す) |
| --- | --- | --- | --- |
| `prepare` | state を読む → collect → select → script → `publish.json`。state にスナップショットと `selected` を書く | `GEMINI_API_KEY`、`GROQ_API_KEY`。`contents: write` | 15 |
| `produce` | service container の VOICEVOX → synth → render。生成物を artifact `video-<runId>` (保持 3 日) に | なし | 60 |
| `notify` | `if: failure()`。失敗を GitHub の Issue で知らせる | `issues: write` | 5 |

### 7.2 `publish.yml`

```yaml
on:
  schedule:
    - cron: "47 9 * * *"    # 毎日 18:47 (日本時間)。遅れを見込んで 19:00 ごろに上がるように
  workflow_dispatch:
    inputs:
      run_id:  { required: false }
      dry_run: { required: false, type: boolean, default: false }
concurrency: { group: publish, cancel-in-progress: false }
permissions: { contents: read }
```

| ジョブ | 中身 | Secrets・権限 | timeout-minutes |
| --- | --- | --- | --- |
| `publish` | 今日の generate の成功した実行を探す (§2.2) → 生成物を取る → 横 → Shorts の順に上げる → state に `published` を書く。`environment: youtube` | YouTube の 3 つ。`actions: read`、`contents: write` | 20 |
| `notify` | `if: failure()`、または生成物がなかったとき | `issues: write` | 5 |

### 7.3 キャッシュと VOICEVOX

- **VOICEVOX**: `produce` ジョブの `services` に `voicevox/voicevox_engine:cpu-<版>` を置く (版は固定し、`latest` を使わない)。ポート 50021。始めに `/version` が返るまで待つ。
- **キャッシュ**: pnpm のストア (`actions/setup-node` の `cache: pnpm`)、Remotion が取る Chrome Headless Shell、日本語のフォント。VOICEVOX のイメージは service container なのでキャッシュしにくい。毎回の取得の時間を PoC で測る。
- **artifact**: 生成物は保持 3 日、`runs/` の途中のもの (台本・音声) は確認用に保持 7 日。Free の容量 500 MB に収まるよう、WAV は FLAC にするか、動画を作った後は残さない。

### 7.4 通知

- 失敗したら `gh issue create` (ラベル `pipeline-failure`。同じ日の Issue があればコメントを足す)。GitHub の Actions の失敗のメールも既定で持ち主に届く。
- 成功したら、ジョブのサマリーに動画の ID と Studio の URL を書く。
- `invalid_grant` が返ったら、通知の本文に「リフレッシュトークンの取り直しが要る」と書く (人の作業)。
- cron は遅れたり、落ちたりする (制約の調査)。落ちた日を取り戻す処理は作らない。

### 7.5 `ci.yml` (PR の確認)

`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm format:check`。外部の API を呼ばない。初期化の Issue で作る (ファイルは人)。

### 7.6 月の分数の見積もり

非公開のリポジトリの Free は月 $12 分 (Linux 2 コアで約 2,000 分)。

| 項目 | 1 日 (推測。PoC で測る) |
| --- | --- |
| 各ジョブの準備 (checkout・pnpm install・artifact) × 3 | 4〜6 分 |
| VOICEVOX のイメージの取得 | 1〜2 分 |
| 音声 (4 分ぶん + Shorts の 2 セリフ) | 1〜3 分 |
| 描画: 横 4 分 1080p | 10〜30 分 |
| 描画: Shorts 60 秒 | 3〜8 分 |
| 投稿 | 1〜2 分 |
| 合計 | 20〜51 分 → 月 600〜1,530 分 |

実測 (公開の標準の runner、4 vCPU、2026-11-30): 音声と 4 分の描画を 1 つの job で動かして、中央値 9.1 分 (8.7〜10.8 分)。内訳は ADR 0001 の追記。公開のリポジトリの分数は無料なので、上の表は、非公開で動かす場合の見積もりとして残す。

PR の CI に月 300 分ほどを残すと、毎日の実行は **1 日 45 分 (月 1,350 分)** を上限の目安にする。

## 8. 量産コンテンツのポリシーと著作権への配慮

YouTube のスパムのポリシー (「Automated or synthetic mass-production」) はチャンネルそのものに効き、収益化のポリシー (inauthentic content) は将来の収益化に効く (制約の調査)。最初から次を作りに入れる。

- **独自の解説**: 台本のプロンプトで、「何ができるか」だけでなく「なぜ今伸びているか」「似たものとの違い」「使いどころと注意」を、自分の言葉で書かせる。`role` の `usecase` と `caveat` を毎回の台本の必須にする (§4 の検査)。
- **写さない**: §4 の原文の写しの検査。README や記事を長く読み上げない、画面に長く写さない。`code` の部品は短い抜粋だけ。
- **出典**: 概要欄に、元のリポジトリ・記事の URL を必ず入れる (プログラムで足す)。
- **クレジット**: 概要欄に `VOICEVOX:<キャラ名>` (`SpeechEngine.credit` から)。BGM を使うときは、その表記も。
- **画像**: テンプレートの描画 (文字・図・コード・カード) だけで作る。スクリーンショット・ロゴ・OG 画像・アバターは使わない。題材のカードは、API から取った文字 (名前・説明・星の数・言語) だけで描く。
- **見た目の変化**: テーマ (色・背景の模様・字の配置) を数種類用意し、題材のキーのハッシュで選ぶ。節の数と部品の並びは台本で毎回変わる。
- **効果音**: Shorts の場面の動き (切り替え・題のグリッチ・節点が灯る・粒が届く・弾く・合わさる・数え上がり・その終わり) の時刻に、短い音を鳴らす。音はコードで合成したもので (`src/render/remotion/sfx/`、CC0)、設定 `sfx` (`enabled`・`volume`・`duck`) で切れる。同じ音は最短 0.25 秒あけて間引き、語りが鳴っている間はさらに小さくする。
- **BGM**: 設定で切り替えられる作りにし、既定は無し。使うかは PoC と検証の後で決める (§14)。使うなら、数曲から回し、Content ID の申し立てのない音源 (YouTube Audio Library など) にする。
- **AI の利用の開示** (決定):
  - 概要欄に「この動画の台本と音声は AI で生成しています」の注記を入れる。
  - `containsSyntheticMedia` は `false` にする。YouTube が開示を求めるのは、実在の人物・出来事と見誤る写実的な合成で、この動画は文字と図のテンプレートと、合成と分かる声のナレーションだけで写実的な映像を含まないため、人が出力を手で直さなくても対象に当たらないと判断する。
  - 判断が変わったときに `true` にできるよう、設定の値 (`youtube.containsSyntheticMedia`) にする。
- **持ち主の確認**: 非公開で上げ、持ち主が見てから公開する。LLM の誤り・言い過ぎは、ここで止める。
- **AI の人格**: 解説役を、人の専門家のように装わせない。健康・法律・金融・政治の題材は `config/exclude.json` のキーワードで外す。

## 9. 描画を公開のリポジトリに分ける案 (PoC の後に決める)

公開のリポジトリの標準のランナーは 4 vCPU・16 GB で、分数は無料 (制約の調査)。描画が非公開の 2 vCPU で遅いときの選択肢として、持ち主は前向き。分けるかは PoC (§11) の結果で決める。分けられる作りは §3.1 で必須にした。

### 9.1 分けたときの仕組み (案)

```
[非公開: videoforge]                   [R2: 1 つのバケット]              [公開: videoforge-render]
 generate (prepare + synth)
   └─ render-input を置く ──────────▶ inputs/<runId>.tar
   └─ render のワークフローを起動 ─────────────────────────────────▶ render.yml (workflow_dispatch, 入力は runId だけ)
                                                                     ├─ inputs/<runId>.tar を取る
                                                                     ├─ 描画 (4 vCPU)
                                      outputs/<runId>/*.mp4 ◀────────┘─ 出力を置く
 publish (19:00 ごろ)
   └─ outputs/<runId>/ を取る ◀──────
```

- **起動**: 非公開の側が、公開の側の `render.yml` を `workflow_dispatch` で起動する。使うトークンは、持ち主の fine-grained personal access token で、対象は公開のリポジトリ 1 つ、権限は Actions の read and write だけ。非公開のリポジトリの Secrets に置く。
- **受け渡し**: Cloudflare R2 の 1 つのバケット。キーは `runId` に推測しにくい文字列を足したもの。公開の側は、そのバケットだけを読み書きできる R2 の API トークンを Secrets に持つ。非公開の側も、同じバケットだけのトークンを持つ。バケットには、数日で消すライフサイクルのルールを付ける。
- **完了の判定**: 公開の側が `outputs/<runId>/done.json` を最後に置く。publish はそれがあるかで判断する (公開の側の実行の状態を API で見に行かない)。
- **公開の側に置く物**: `src/render/` (描画のコード、テーマ、フォント) と、その CLI だけ。題材の取得・台本・投稿のコードは置かない。
- **見える物 (事実)**: 公開のリポジトリの Actions のログ・artifact・`workflow_dispatch` の入力は、誰でも見られる。そのため:
  - 台本・音声・動画を公開の側の artifact に置かない (R2 だけを通す)
  - 描画のログに、字幕の文・題材の名前・R2 のキーを出さない
  - `workflow_dispatch` の入力には `runId` だけを渡す
  - 持ち主が公開する前の動画の中身が、公開の側に残らない
- 費用: R2 は月 10 GB まで無料、外への転送は無料 (構成の調査)。1 日の生成物は数百 MB で、数日で消せば枠の中。R2 のアカウントは人が作る。

### 9.2 分けるかの判断の材料

| | 分けない (非公開 2 vCPU) | B': 静止画 + FFmpeg 直 (非公開) | 分ける (公開 4 vCPU) |
| --- | --- | --- | --- |
| 速さ | 未計測 (公開の 4 vCPU の約 2 倍の見込み) | 未計測 (速い見込み) | 4 分の描画 中央値 268.8 秒、job の全体 約 9 分 (2026-11-30、ADR 0001 の追記) |
| 動き | あり | ほぼなし | あり |
| 増える物 | なし | 描画の実装がもう 1 つ | リポジトリ 1 つ、R2、トークン 2 種 |
| 月の分数 | 食う | 少し食う | 描画の分は無料 (リポジトリを公開にしたので、分けなくても同じ) |

## 10. テストの方針

- テストの道具は初期化の Issue で決める (Vitest を推す。TS と ESM をそのまま扱え、モックが揃う)。テストはコードの隣に `*.test.ts`。
- **外部の API は呼ばない。** `fetch` を差し込めるようにし、テストでは記録した応答 (fixture) を返す。Gemini・Groq・YouTube のクライアントは、§3 のインターフェースのモックを渡す。

| 対象 | 単体で確かめること (例) |
| --- | --- |
| 読みの辞書 | 辞書のファイルの検証 (カタカナ以外・モーラ数を超えるアクセント・表記の重なりが落ちる)。`replace` の置き換え。LLM の案の検査と辞書の優先。未登録の英字の語の検出。報告から辞書の下書きを作る |
| 試聴の道具 | VOICEVOX 互換のアダプターが `/speakers` から一覧を作る。ユーザー辞書の退避と復元 (合成が途中で失敗しても戻る)。辞書あり・なしで 2 つの WAV。RTF の計算と温めの除外。ファイル名の置き換え。エンジンが動いていないときに起動の手順を出す |
| スキーマ | 正しい台本が通る。`speaker` の不一致、字数の超過、節の不足、`shorts.sectionIds` の不在・飛びが落ちる。Zod から作った JSON スキーマのスナップショット |
| ソース | GitHub Search・RSS・HN の fixture から `Candidate` を作る。RSS の壊れた項目を飛ばす。HN の GitHub の URL を `github:` のキーに寄せる |
| 選定 | 90 日以内の `published` と 3 日以内の `selected` を外す。除外の一覧に当たるものを外す。星の前日差、前日がないときの近似。LLM が失敗したら点数の 1 位 |
| 台本 | 予備の連鎖: 1 つ目が検証に落ちる → 作り直し → 2 つ目へ。原文の写しの検査 (30 字の一致を見つける)。`usecase`・`caveat` の必須 |
| 音声・タイムライン | synth の始めに辞書と LLM の案を `replaceUserDict()` で入れる。WAV の長さの読み取り。間の足し方。Shorts が本編の WAV を使い回し、`hook`・`outro` だけを合成する。58 秒を超えたら後ろから外す |
| 描画 | `render-input.json` のスキーマ。長さ・フレームの純粋な関数。テーマが題材のキーで決まる。`src/render/` が他を import しない (lint) |
| 投稿 | **メタデータに必ず `privacyStatus: "private"` が入り、`publishAt` が入らない** (引数で何を渡しても)。概要欄に出典・クレジット・AI の注記が入る。`containsSyntheticMedia` が設定の値になる。Shorts の概要欄に本編の URL。`invalid_grant` を通知の種類に変える。同じ `runId` で 2 回目を上げない |
| 生成と投稿の受け渡し | 今日の成功した実行を選ぶ (日本時間の日付の境目)。なければ上げずに通知 |
| 実行器 | `--from` で前の段階を飛ばす。入力のハッシュが変わったら作り直す |

- **通しの確認** (`local-heavy` のラベルの Issue だけ): VOICEVOX の Docker と描画を、手元か `workflow_dispatch` の Actions で動かす。投稿は `--dry-run` か、テスト用のチャンネル (人が用意) だけ。本番のチャンネルへは人が上げる。
- 描画の見た目は自動で比べない (最初の版)。通しの確認で作った動画を人が見る。

## 11. 最初の試作 (PoC) で処理時間を測る計画

目的: 音声と 4 分の描画が月の分数に収まるかを測り、(1) Remotion のままか、(2) 静止画 + FFmpeg 直に替えるか、(3) 描画を公開のリポジトリに分けるかを決める。

- 置く物: 固定の台本 (約 1,400 字、4 分前後) とその Shorts の切り抜き、代表的なテンプレート (タイトル・カード・箇条書き・コード・字幕・簡単な出入りの動き。ぼかし・影・グラデーションは画像にしておく)。中身は架空の題材にする。
- 測る所 (どちらも `workflow_dispatch` の計測用のワークフロー。ファイルは人が作る):
  - **非公開 2 vCPU**: このリポジトリ
  - **公開 4 vCPU**: 計測のための一時の公開のリポジトリ (人が作る)。描画のコードと架空の題材の入力だけを置く
- 各所で、日を変えて 3 回。各回、壁時計の時間・最大メモリ・出力の大きさを記録する:
  1. VOICEVOX のイメージの取得と起動 (非公開の側だけ)
  2. 音声の合成 (セリフごと、全部で)
  3. Remotion: 横 1920×1080・30fps・4 分。`concurrency` を 1・2・3 (4 vCPU では 4 も) で (`npx remotion benchmark` を使う)
  4. Remotion: Shorts 1080×1920・60 秒
  5. 比べる物: 静止画 + FFmpeg 直 (各節の静止画を Remotion の `renderStill` で作り、FFmpeg で音声と ASS の字幕と合わせる)。横 4 分
  6. ジョブの全体の分数 (課金の分)
- 判断 (中央値で):
  - 非公開で、横 4 分の描画が **30 分以下**、かつ毎日の全体が **45 分以下** → Remotion のまま、分けない
  - 超えたら、まず軽くする (JPEG のフレーム、`concurrency`、重い CSS を画像に、動きを減らす) を試す
  - それでも超える → §9.2 の表に計測の値を入れ、「静止画 + FFmpeg 直」か「公開のリポジトリに分ける」かを人が決める
  - メモリが 7 GB を超える、または描画が失敗する → 同じく人が決める
- 結果は [ADR 0001](../adr/0001-language-and-rendering.md) の追記に書く。公開の 4 vCPU の計測 (3 回) は済み、結論は Remotion を続ける、描画は分けない。

## 12. Issue の分け方 (案)

依存の順。ラベル: `P` = `pipeline`、`I` = `infra`、`L` = `local-heavy`、`H` = `human:task` を含む、`D` = `human:decision`。

| # | Issue | 依存 | ラベル | 受け入れ条件 (要点) | テストケースの案 |
| --- | --- | --- | --- | --- | --- |
| 1 | **プロジェクト初期化** | なし | I, H (CI の workflow とブランチ保護) | `package.json` (pnpm・Node の版の固定)、TS の設定 (strict)、ESLint・Prettier・Vitest、scripts の `lint`/`typecheck`/`test`/`format:check` が通る。`.gitignore` から Expo・Supabase・Workers の行を外し `runs/`・`audition/` を足す。`.env.example`。`config/exclude.json` (空)。`ci.yml` の案を Issue に貼り、人が置く。`AGENTS.md` の Commands を確定する (人) | 空のテストが 1 件通る。崩した整形で `format:check` が落ちる |
| 2 | コアの型・台本のスキーマ・実行器 | 1 | P | §4 の Zod のスキーマ (切り抜きの `shorts`、`pronunciations`)、`Candidate`/`Topic` の型、`manifest.json`、`--from`/`--to`/`--dry-run`、設定の読み込み (`containsSyntheticMedia`・BGM・重複の日数) | §10 のスキーマと実行器の行 |
| 3 | 描画の入力の形 (`RenderInput`) と切り離し | 2 | P | `src/render/schema.ts`、`src/render/` から他を import しない lint のルール、`pnpm vf render --input --out` の CLI の骨組み (描画の中身は 14) | スキーマの正誤。import のルールに違反する例が lint で落ちる |
| 4 | PoC: 処理時間の計測 | 1, 3 | I, L, H (計測の workflow と一時の公開のリポジトリ) | §11 の 1〜6 を、非公開 2 vCPU と公開 4 vCPU で 3 回ずつ測る。結果を ADR 0001 に追記し、§9.2 の表を埋める | — (計測) |
| 5 | 状態の保存 (state ブランチ) | 2 | P | 読み書き、初回の作成、30 日より古いスナップショットの削除、`selected`/`published`、push の競合の再試行 | 一時の git リポジトリで読み書き・削除・競合 |
| 6 | ソース: GitHub Search と星の前日差 | 2, 5 | P | §5.2 の検索、スナップショット、差の計算、README の取得 | §10 のソース・選定の行 |
| 7 | ソース: RSS と HN | 2 | P | Zenn・Qiita・はてな・GitHub Blog・HN。GitHub の URL の寄せ | 同上 |
| 8 | 選定と重複除外 | 5, 6, 7 | P | §5.3・§5.4。除外の一覧、LLM での選択と、失敗のときの点数の 1 位 | 同上 |
| 9 | 台本の生成 (Gemini → Groq) と検査 | 2, 10 | P | 予備の連鎖、§4 の検査、Shorts の節の選択、プロンプトの版を残す。プロンプトに辞書の語を渡し、`pronunciations` (読みの案) を出させ、検査し、`pronunciation-report.json` (LLM の案・未登録の語) を書く (§3.4)。モデル名を定数にし確かめた日を書く | §10 の台本と読みの辞書の行 (LLM の案の検査、未登録の語の検出) |
| 10 | **読みの辞書** | 2 | P | `config/pronunciation.json` のスキーマと検証、初めの語 (50〜100 語)、VOICEVOX 互換のアダプターの `getUserDict`/`replaceUserDict`、`mode: "replace"` の置き換え、`pnpm vf dict suggest --run-id` (報告から下書き)。ユーザー辞書の API の項目は使う版の `/docs` で確かめる | 辞書のファイルの検証 (カタカナ以外・モーラ数を超えるアクセント・表記の重なり)。置き換え。ユーザー辞書の API はモック。下書きの出力 |
| 11 | **声の試聴の道具** | 2, 10 | P | §3.3。VOICEVOX と AivisSpeech (同じアダプター)、`voices list`・`voices audition`・`voices say`、決まった台本、辞書あり・なし (`--dict`)、ユーザー辞書の退避と復元、`results.csv`・`index.html`・RTF の中央値。アダプターは本番 (13) と共有する | HTTP はモック (`/speakers`・`/audio_query`・`/synthesis`・ユーザー辞書の fixture)。途中で失敗しても辞書が戻る。辞書あり・なしで 2 つの WAV。RTF の計算と温めの除外。ファイル名の置き換え。エンジンが動いていないときの表示 |
| 12 | **エンジンと声の選択** | 11 | D | 持ち主が手元で試聴し、エンジン・話者・スタイルを決め、規約とクレジットの要否を確かめる。初めの辞書の読みも聞いて直す。設定の値と ADR 0002 の追記はエージェントが反映 | — (人) |
| 13 | 音声: タイムライン・`render-input` の組み立て | 3, 10, 11 (12 は仮の声で先に進めてよい) | P | 設定の声で合成。synth の始めに辞書と LLM の案をユーザー辞書に入れる。間、Shorts の WAV の使い回しと `hook`/`outro` の合成、58 秒の切り詰め、クレジット | §10 の音声の行 |
| 14 | 描画: Remotion の横と Shorts の切り抜き、サムネ | 3, 4, 13 | P (通しの描画は L) | 2 つの Composition (Shorts は選んだ節を縦の構図で)、テーマ 3 種以上、`Visual` の部品、字幕、`calculateMetadata`、BGM の切り替え (既定は無し)。`render-input/` だけで動く | §10 の描画の行 |
| 15 | 投稿: YouTube と dry-run | 2 | P, H (Google Cloud の設定とトークンの取得) | `privacyStatus: "private"` の固定、`publishAt` を送らない、メタデータ (出典・クレジット・AI の注記・Shorts に本編の URL)、`containsSyntheticMedia` を設定から、resumable upload、二重の投稿の防止、投稿後の `private` の確かめ、トークンを取る手元の道具 | §10 の投稿の行 |
| 16 | 生成と投稿のワークフロー | 5〜15 | I, H (workflow のファイル) | §7.1・§7.2 の YAML の案と、受け渡し (今日の成功した generate を探す)・間に合わないときの通知のコードを Issue に書く。読みの報告をジョブのサマリーに出す。Environment `youtube` | 受け渡しの単体テスト。dry-run の `workflow_dispatch` で通る |
| 17 | 通しの確認 | 12, 16 | I, L, H (テスト用チャンネル) | dry-run で横と Shorts ができる。テスト用チャンネルに非公開で上がる。8 日以上続けて動き、トークンが切れない | — (実機) |
| 18 | (条件つき) 描画を公開のリポジトリに分ける | 4 の結論が「分ける」のとき | I, H (リポジトリ・R2・トークン) | §9.1 の仕組み。公開の側のログに台本の文が出ない | 受け渡しの単体テスト (R2 はモック) |

- 4 (PoC) は 2・3 と並べて早く始め、14 の前に結論を出す。PoC の音声は VOICEVOX で測る。12 で AivisSpeech を選んだら、Actions での速さを追加で測る。
- 10 (辞書) は 11 (試聴) の前に要る。辞書あり・なしを聞き比べるため。
- 17 は、ADR 0003 の Google Cloud の設定 (人) と、12 の声の選択が終わってから始める。

## 13. リスク

| リスク | 影響 | 対策 |
| --- | --- | --- |
| `privacyStatus` の指定漏れで公開になる | 確認前の動画が公開される | 定数で固定、単体テスト、投稿の直後に `videos.list` で確かめて通知 |
| 描画が遅く、月の分数を超える | 毎日動かせない | §11 の PoC、§9 の分ける案 |
| 生成が 19:00 に間に合わない | その日の投稿がない | 早朝に生成、失敗をすぐ通知、手動の publish |
| リフレッシュトークンが失効する | 投稿が止まる | `invalid_grant` の通知、8 日以上の実機の確認 ([ADR 0003](../adr/0003-youtube-oauth.md)) |
| Gemini の無料枠の上限が分からない・変わる | 台本が作れない | 予備の連鎖 (Groq)。1 日の呼び出しを数回に抑える |
| LLM の誤り・言い過ぎ | 誤情報、音源の規約の違反 | 持ち主の確認 (非公開)、プロンプト、出典の明記 |
| 量産のポリシーに触れる | チャンネルの停止、将来の収益化の不可 | §8 |
| cron の遅れ・落ち | その日の動画がない | 許す (1 日 1 本を超えない)。続けて落ちたら通知 |
| state ブランチの書き込みの競合 | スナップショットが抜ける | `concurrency`、push の失敗の再試行 |
| 読み間違い (英字の略語・製品名) | 聞きにくい、誤った情報に聞こえる | §3.4 の辞書・LLM の読みの案・未登録の語の報告、持ち主の確認 |
| 外部の仕様の変更 (モデルの停止・クォータ) | 動かなくなる | 定数に確かめた日を書き、失敗の通知で気づく |

## 14. 決定と未決事項

### 14.1 ゲート B の決定 (2026-11-30)

| 論点 | 決定 | 書いた所 |
| --- | --- | --- |
| OAuth | 案 1 (External・本番・Google の検証は受けず自分だけ) | [ADR 0003](../adr/0003-youtube-oauth.md) |
| 声 | 1 人のナレーション。エンジンは VOICEVOX を既定の推奨とし、最終の選択は持ち主の試聴の後 (VOICEVOX・AivisSpeech。Gemini TTS は対象外) | §3.3、[ADR 0002](../adr/0002-speech-engine.md) |
| 読み | 技術の用語の辞書をリポジトリで持ち、両方のエンジンのユーザー辞書に入れる。LLM に読みの案を出させ、未登録の語を報告する | §3.4 |
| AI の開示 | 概要欄に注記、`containsSyntheticMedia: false` (設定の値) | §8 |
| スクリーンショット・ロゴ・OG 画像 | 使わない | §8 |
| 画像 | テンプレートの描画だけ | §8 |
| 描画を公開のリポジトリに分ける | 切り離せる作りを必須に。分けるかは PoC の後 | §3.1・§9・§11 |
| BGM | 設定で切り替え (既定は無し)。使うかは後で | §8 |
| 重複の除外 | 90 日。除外の一覧は `config/exclude.json` (初めは空) | §5 |
| 時刻 | 生成は早朝、非公開のアップは 19:00 ごろ | §2.2・§7 |
| Shorts | 毎日、本編の切り抜き。音声は本編の WAV を使い回す | §4 |
| 言語と描画 | TypeScript + Remotion (PoC の後で追記) | [ADR 0001](../adr/0001-language-and-rendering.md) |

### 14.2 残った未決事項

1. 音声のエンジンと声 (話者・スタイル)。持ち主が §3.3 の道具で試聴し、規約を読んで選ぶ。決まるまでは VOICEVOX の仮の話者 ID で作る。
2. 描画の方式と、公開のリポジトリに分けるか (PoC の後)。
3. BGM を使うか、使うなら音源と置き場所 (PoC・検証の後)。
4. 字数の上限の値、テーマの数 (PoC の後。実装の中で決めてよい)。
5. 将来の選択肢: `status.publishAt` で決まった時刻に自動で公開する (今は「公開は人が行う」の決まりに反するので採らない)。

## 15. 確かめられていないこと (調査から引き継ぐ)

- Actions での処理の時間 (PoC で測る)
- Gemini の無料枠の RPM / RPD、`youtube.upload` が sensitive か restricted か
- 本番・未検証の OAuth で 7 日の制限が本当になくなるか (8 日以上の実機の確認)
- カスタムのサムネの前提 (チャンネルの確認)
- VOICEVOX ENGINE と AivisSpeech Engine のユーザー辞書の API の細部 (項目の名前、アクセントの型の数え方、表記の正規化、AivisSpeech での当たり方)。実装のときに使う版の `/docs` で確かめる
- 記事のページの取り方: 決まり (5.1) を満たすページだけを取る。決まりの一覧 (AI のクローラの名前・意思表示の項目・報道のドメイン) は、サイトの方針の変化に合わせて見直す。`Content-Usage` の書式は IETF の草案で、まだ変わりうる
