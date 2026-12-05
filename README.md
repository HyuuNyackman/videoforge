# videoforge

技術ニュースの解説動画を自動で作り、YouTube に非公開でアップするパイプラインです。

## 開発の始め方

Node.js は `.nvmrc` の版、pnpm は `package.json` の `packageManager` の版を使います。

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
```

手元で動かすときは、`.env.example` を `.env` にコピーして値を入れます。`.env` はコミットしません。

### LLM のキーとモデルの切り替え

題材の選定と台本は、Gemini の無料枠を先に使い、混雑などで使えないときだけ、有料の Claude Haiku に落とします。キーは `GEMINI_API_KEY` と `ANTHROPIC_API_KEY` です。どちらかがなければ、その提供元のモデルを飛ばして、警告を出します。

- `config/videoforge.json` の `llm.modelOrder` に書いた順に、モデルを **1 回ずつ**試します。既定は `gemini-4-hydrogen` → `gemini-3.8-flash` → `claude-haiku-5-5` の 3 つです。提供元はモデル名の頭 (`gemini-`・`claude-`) で決めます。
- 段 (`select`・`facts`・`outline`・`write`・`review`) ごとに別の順も持てます (`llm.stageModelOrder`。書いていない段は `modelOrder`)。台本の文を書く段 (`write`: 語り・Shorts の場面・テロップ) は、頭の良いモデルを優先し、`gemini-4-hydrogen` → `claude-sonnet-5-5` → `gemini-3.8-flash` → `claude-haiku-5-5` の 4 つです。Sonnet が呼ばれるのは、この段で Gemini 4 が使えないときだけです。題材選び・事実の整理・構成・見直しは `modelOrder` の順です。
- 同じモデルでのやり直し・待ち・周回はしません。503・429・タイムアウト・接続の失敗・400 のどれでも、また出力が検証 (Zod など) に落ちたときも、次のモデルへ進みます。検証に落ちた問題は、次のモデルのプロンプトに添えます。前の段階で失敗したモデルは、後の段階では、その段の順の最後に回します (ほかが全部だめなときだけ呼び直します)。
- 選定と台本を合わせて LLM に使う時間 (呼び出しの合計) は、`llm.maxTotalMs` (既定 25 分) までです。超えたら、以降の呼び出しはせず止まります (選定は点数の 1 位に戻り、台本は失敗します)。
  - 上限は、呼び出しを始める前に見ます。残りが 1 ミリ秒でもあれば呼び始め、その呼び出しは、そのモデルのタイムアウトまで待ちます。よって LLM の時間の最悪値は、`maxTotalMs` に、最後に始めた呼び出しのタイムアウトの最大を足した値です。
  - 既定の設定での最悪値: 25 分 + 180 秒 (文を書く段の Gemini 4 Hydrogen のタイムアウト。ほかのモデルは 90 秒か、既定の 120 秒) = 28 分。
  - 生成の `prepare` ジョブの上限は 40 分 (`.github/workflows/generate.yml`) なので、LLM の最悪値 28 分を引いた残り 12 分を、リポジトリの取得・`pnpm install`・題材の取得・記事の本文の取得 (1 件 15 秒まで)・発音の確認・成果物の保存に使います。この残りの最悪値は、このリポジトリではまだ測っていません。`prepare` が 40 分を超えるかは、実行の `manifest.json` と Actions の時間で見てください。
  - `maxTotalMs` を大きくするとき、または文を書く段のタイムアウトを延ばすときは、この計算を見直してください。
- Gemini の thinking の水準、Claude の effort、タイムアウトは、モデルごとに `llm.models` で決めます。既定では、`gemini-4-hydrogen` を `thinkingLevel: "low"`・90 秒、`claude-haiku-5-5` を `effort: "medium"` にしています。台本は JSON スキーマの出力で、深い推論は要らないためです。
- 段ごとに、その上書きを `llm.stageModels` で書けます (段 → モデル → 設定。書いた項目だけ `llm.models` の値を置き換えます)。既定では、文を書く段 (`write`) の `gemini-4-hydrogen` だけ、`thinkingLevel: "high"`・180 秒です。語りの言い回しを考える段なので、深く考えさせるためです。他の段は `low`・90 秒のままです。
- `gemini-4-hydrogen` の thinking の水準 (`low`・`medium`・`high`・`xhigh`。既定は `high`。`minimal` は使えない) は、公式の thinking のページ (https://ai.google.dev/gemini-api/docs/thinking。2026-12-03 に確かめた) で確かめました。`thinkingConfig.thinkingLevel` の書き方は、generateContent の API のリファレンスで確かめました。
- Gemini の 429 は、応答の本文 (`details` の `QuotaFailure` の `quotaId`) を見て、1 日の枠の使い切りと、1 分あたりの上限を見分けます。見分けられないときは、使い切りとして扱います。使い切ったモデルは、その実行では API を呼ばずに飛ばします。飛ばしたモデルは、ログと `manifest.json` の `llm.quotaExhausted` に残ります。Gemini がすべて使い切りで、Claude も使えない (キーがない・失敗した) ときは、「Gemini の無料枠を使い切った。太平洋時間の 0 時 (日本時間の 17 時。夏時間の間は 16 時) 以降に再実行する」で止まります。通知には `--kind quota-exhausted` か `--error-kind gemini_quota_exhausted` を渡すと、この文が本文に入ります。
- 1 回の実行で LLM を API に実際に送る回数 (題材の選定と台本の合計。使い切りで飛ばしたモデルは数えません) は `llm.maxCallsPerRun` までです。既定は 20 回です。台本は 4 つの段階 (下の「台本の作り方」) に分けるので、順調なら選定 1 回 + 台本 4 回の 5 回で済みます。すべての呼び出しが全モデルを順に回っても、文を書く段が 4 つ、ほかの 4 つが 3 つずつで 4 + 4 × 3 = 16 回で、スキーマを断られた Gemini の JSON モードへの送り直しの余裕を足して 20 回です。1 つのモデルを呼ぶ回数は `llm.maxCallsPerModel` (既定 8 回) までです。Gemini の無料枠は 1 日にモデルごと 20 回なので、1 つのモデルに集まっても 12 回が残り、その日のうちに手で 1 回やり直せます。
- Claude は公式の SDK (`@anthropic-ai/sdk`) で呼びます。SDK の自動のやり直しは 0 回にして、順の制御はこちらで行います。構造化出力は `output_config.format`、thinking は既定の adaptive のまま、深さは `output_config.effort` で決めます。既定の effort は Haiku が `medium`、Sonnet が `high` なので、どちらも `medium` を明示します (`llm.models` で変えられます)。`thinking.budget_tokens`・`thinking: {"type": "disabled"}`・`temperature` などは、どちらのモデルでもエラー (400) になるので送りません。`max_tokens` は 16000 です。`stop_reason` が `max_tokens` や `refusal` のときは失敗として、次のモデルへ進みます。単価 (100 万トークンあたり。Haiku は入力 $0.10・出力 $0.50、入力が 100K トークンを超える呼び出しは $0.50・$2.50。Sonnet は入力 $2・出力 $10) は `src/llm/models.ts` にあり、ログに概算の費用を出します。
- 台本の `sections[].visual.component` は、スキーマの `enum` で縛り、JSON モードのプロンプトにも使える値の一覧を入れます。それでも知らない値が返ったら、検証には落とさず `bullets` に置き換えて (`items` が使えなければ、その節の本文から箇条書きを作る)、ログに警告を出し、`script.check.json` の `warnings` に残します。
- API に渡すスキーマは簡単にします。型と必須の項目だけを残し、長さ・個数・パターン・長い `enum`・説明は外します (`src/llm/schema.ts`)。外した制約は、受け取ったあとに Zod で検証します。
- 「スキーマが複雑すぎる」という 400 (`too many states`) が返ったときは、待たずに、同じモデルへスキーマを渡さず JSON の出力だけを指定する形 (JSON モード) で 1 回だけ送り直します。形の説明はプロンプトに入れ、出力は Zod で検証します。これは別の形の要求で、呼ぶ回数 (`llm.maxCallsPerRun`) には数えます。
- 段階ごとの `llm` (ログと実行の `manifest.json`) に、書いたモデル (`model` は最後に成功したもの、`models` はその段階で成功したもの全部)、呼んだ回数 (`calls`)、Claude の入出力のトークン数 (`tokens.input`・`tokens.output`) が残ります。どの形で成功したかは `schemaForm` (`schema` は簡単にしたスキーマ、`json` は JSON モード)、JSON モードに落とした回数は `jsonModeFallbacks` です。
- すべてのモデルが失敗したときは、モデルごとの理由を並べて止まります。

#### 簡単にしたスキーマが通るかを、本物の API で確かめる

モデルごとにスキーマの受け付け方が違うので、`llm.modelOrder` のモデルを変えたときや、台本のスキーマ (`src/core/script-schema.ts`) を変えたときは、手元で 1 回ずつ確かめます。CI では本物の API を呼びません。

1. `.env` に `GEMINI_API_KEY` と `ANTHROPIC_API_KEY` を入れます。
2. 4 つのモデル (`gemini-4-hydrogen`、`gemini-3.8-flash`、`claude-haiku-5-5`、`claude-sonnet-5-5`) を、1 つずつだけにして、台本を作ります。`llm.modelOrder` を 1 つだけにし、`llm.stageModelOrder` を `{}` にした設定ファイル (Sonnet は、`stageModelOrder.write` を 1 つだけにして確かめる)を用意し、`pnpm vf generate --config <その設定> --run-id llm-check-<モデル名> --to script` で、台本の段階まで動かします。そのモデルだけが使われます。Gemini は無料枠、Claude は有料なので、モデルごとに 1 回だけにします。
3. 実行の `manifest.json` の `stages.script.llm` を見ます。`model` が確かめたモデルで、`schemaForm` が `schema` なら、簡単にしたスキーマが通っています (Claude は `tokens` も出ます)。`json` や `jsonModeFallbacks` が出ていたら、そのモデルはスキーマを断っています (JSON モードで成功はしています)。ログの `スキーマを受け付けませんでした` でも分かります。
4. 503・529 やタイムアウトで失敗したときは、そのモデルのスキーマの確認にはなりません。時間をおいてやり直します。

### 題材の足切り

星を水増しした、不正なソフトの配布とみなせるリポジトリは、題材にしません。点数の高い順に調べ、当たったものは外して、件数と理由をログに出します。LLM の選定が失敗して点数の 1 位にするときも、足切りを通った候補だけから選びます。値と語の一覧は `config/vet.json` にあります。

- 作られて `youngRepoDays` 日以内で、1 日あたりの星が `maxStarsPerDay` を超える (`star-surge`)
- 作者のアカウントが `minAuthorAgeDays` 日より新しい (`new-author`、GitHub の users API。点数の上位 `maxChecked` 件だけ)
- README が `minReadmeChars` 字より短い、またはない (`thin-readme`)
- README が配布物 (exe・zip・msi・apk・dmg) やダウンロードに誘導する (`download-link`、`downloadPatterns`)
- 題・説明・README に `terms` の語がある (`term`)
- 題・説明・README に `policyTerms` の語がある (`policy`・`policy-in-readme`)。声の利用規約が、誹謗中傷・第三者に不快感を与えるもの・特定の思想や団体に関わるものへの利用を禁じているため、政治 (選挙・政党・政策の主張)、宗教、思想や団体の主張の題材を外します。AI の法規制のような技術の規制のニュースも、政治の主張と分けにくいので、まとめて外します
- 情報を取れなかったものは、確かめられないので外す (`unverified`)

LLM の選定の指示にも、同じ題材を選ばないことを入れています。

### 台本の作り方 (4 つの段階)

台本は、LLM を 1 回呼んで書くのではなく、4 つの段階に分けて作ります。各段階の出力は、実行のディレクトリに残り、archive にも入ります。

| 段階      | 入力                | 出力のファイル                                           | 内容                                                                                             |
| --------- | ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1. 事実   | 材料 (`topic.json`) | `script.facts.json`                                      | 材料から事実を抜き出す。各事実に `source` (材料の種類) と `evidence` (材料のどこからか) を付ける |
| 2. 構成   | 事実の一覧          | `script.outline.json`                                    | 決まった構成の節ごとに、使う事実と要点を決める                                                   |
| 3. 書く   | 事実・構成          | `script.draft.json`                                      | 構成の節の並びで台本 (下書き) を書く                                                             |
| 4. 見直し | 材料・事実・下書き  | `script.review.json` (指摘と、使った台本)、`script.json` | 薄いところ・根拠のないところ (材料にない数字・固有名詞・推測) を指摘して直す                     |

- 決まった構成は、「何が新しいか → なぜ注目か → 仕組み → 具体的な使いどころ・例 → ほかとの違い → 注意点・限界」で、最後に任意でまとめの節を足します。台本の節の種類 (`role`) とは、`hook`・`overview`・`detail`・`usecase`・`detail`・`caveat` (・`summary`) の順に対応します (`src/script/steps.ts`)。節の型がそろわない構成と、構成と節の並びが合わない台本は、作り直します。
- 事実は材料にあるものだけを使い、材料から言い切れないことは推測と分かる言い方にします。見直しの段階で、材料にない数字・固有名詞を指摘させて直します。プログラムも、材料にない数字の疑い (2 桁以上の数と小数) を見つけて見直しに渡し、最終の台本に残った疑いを `script.check.json` の `ungroundedNumbers` に残します。
- 見直しの出力は、台本の検査 (写し・必須の節・侮辱の語・Zod) を通します。通らなければ作り直し、それでも通らなければ (または LLM を呼べなければ)、検査を通った下書きを使います (`script.review.json` の `applied: false`)。
- 材料は、GitHub の題材では README に加えて、最新のリリースの注記 (あれば)、主な言語、最上位のディレクトリ・ファイルの名前、ライセンスです (`topic.json` の `materials` と `license`)。足切りで取った README は使い回し、本文の取得は 4〜5 回の API 呼び出しです。記事の本文 (`materials.articleBody`) は、下の「記事の本文の取り方」のとおり、GitHub Blog と Qiita の題材だけ、台本の段階で取って差し込みます。
- `script.check.json` の `stageAttempts` に、段階ごとに LLM を呼んだ回数が残ります。

### 記事の本文の取り方

選んだ題材が GitHub Blog・Qiita の記事か、決まりを満たす記事のページ (Zenn、はてなブックマーク・Hacker News のリンク先) のときだけ、台本の段階 (dry-run 以外) で本文を取り、台本の材料 (`article`) に入れます。はてな・Hacker News のページそのものは取りません。

| ソース       | 取り方                                                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Blog  | フィード (`config/feeds.json` の `fullText.urlPattern` に合う URL) の `content:encoded` にある全文を使う。Changelog は対象外                                   |
| Qiita        | 公式の API v2 (`GET /api/v2/items/<id>`) の `body` (Markdown) を使う。記事のページの HTML は取らない (公式ヘルプがスクレイピングを禁じている)                  |
| 記事のページ | Zenn の記事とリンク先のページの HTML を取り、Mozilla Readability で本文を抜き出す。下の決まりをすべて満たすときだけ。決まりの設定は `config/article-page.json` |

記事のページを取る決まり ([ADR 0004](docs/adr/0004-article-page-fetch.md)):

- robots.txt (RFC 9309) で禁じられていなければ取る。4xx は制限なし、5xx・届かないときは取らない。`Crawl-delay` は守る。
- `ChatGPT-User`・`Claude-User`・`Perplexity-User`・`GPTBot`・`ClaudeBot`・`Google-Extended`・`CCBot` のどれかが禁じていれば取らない。
- `Content-Usage` の `ai-use=n`、`Content-Signal` の `ai-input=no`、`noai` (`X-Robots-Tag`・meta robots)、`tdm-reservation: 1` があれば取らない。
- 大手の報道のサイトのドメイン (`denyDomains`) は取らない。
- 取るのは選んだ 1 件で、robots.txt 1 回とページ 1 回。取らなかったときは、ログに決まりの名前だけを出します (URL は出しません)。

- 取った HTML・Markdown から、本文の文字だけを残します。コードの塊は残し、画像・スクリプト・装飾は除きます。
- 長さの上限は `config/videoforge.json` の `articleBody.maxChars` (既定 12,000 文字、最大 30,000) です。超えた本文は捨てずに、段落の境目に寄せて先頭から上限までで切って使います (コードの塊の途中で切れたら閉じます)。切ったことと元の文字数は、ログと `script.check.json` の `articleBody` (`truncated`・`originalChars`) に出します。写しの検査は、切ったあとの本文に当てます。応答を読むバイト数にも上限 (5 MiB) があり、超えたら本文は使いません。待ちの上限は `articleBody.timeoutMs` です。
- 取れなかったとき (HTTP のエラー・全文がない・応答が大きすぎる) は、警告を出し、今までどおり要約 (`excerpt`) で台本を作ります。
- 本文は `topic.json` には書きません。台本を作る間だけ実行のディレクトリに `article-body.txt` として置き、段階の終わりに消します。archive の許可の一覧には入れません。ログと `script.check.json` には、取れたかどうかと文字数だけを出します。
- 写しの検査 (`checkCopy`) は、説明・抜粋・リリースの注記に加えて、この本文にも当てます。本文と 30 字以上同じ文字列が続くセリフは、作り直しの対象です。
- 取るときの HTTP には、`videoforge/<版> (+https://github.com/HyuuNyackman/videoforge)` の User-Agent を付けます。
- 概要欄には、これまでどおり出典を載せ、本文をそのまま読み上げません。

### 台本の書き方の制限

台本の指示に、製品・企業・作者・利用者を貶めない、断定的に否定しない、根拠のない比較や噂を書かない、特定の思想・団体への賛否を書かない、ことを入れています。作った台本に `config/script-policy.json` の `insultTerms` (強い否定・侮辱の語) があれば、既存の作り直し (1 回) に回し、見つけた語を次の指示に載せます。

リポジトリ単位で外すときは、`config/exclude.json` の `keys` に `github:<owner>/<repo>` を足します。

### 手元のメモを題材の候補に加える

手元の Obsidian の vault の `Inbox` にある「調べたいこと」のメモを、題材の候補に加えられます。メモの題と URL だけを、暗号化して `state` ブランチの待ち行列に置きます。メモの本文 (題と URL 以外) は、読み取りも、保存も、ログへの出力もしません。

- 送るのは、`<vault>/Inbox` の `.md` (サブディレクトリは見ない) の、最初の `# 見出し` (なければファイル名) と、本文中の URL です。URL のないメモ、認証情報つきの URL、http(s) でない URL は飛ばします。同じファイル名のメモは、足し直しません。
- 待ち行列は、AES-256-GCM で暗号化した 1 つのファイル (`inbox/queue.enc.json`) です。書くたびに nonce を作り直します。リポジトリは公開なので、平文の題・URL は、リポジトリにもログにも出しません。選ばれた題材の URL だけは、動画の出典として出ます。
- 選ぶ段では、待ち行列の使っていないメモの URL (足した順に `inbox.maxCandidates` 件、既定 10) の公開の情報 (GitHub は API の説明・星・言語、ほかはページの `<title>` と説明) を取り、ニュースの候補と一緒に選びます。メモの題は使いません。メモの候補は `candidates.json` に書きません。LLM に渡す候補には、点数が低くてもメモの候補の枠 (2 件) を空けますが、メモを無条件には優先しません。
- 選ばれたメモは「使った」になり、二度は選びません。dry-run では、待ち行列を読まず、使った印も付けません。
- 鍵 (`VF_INBOX_KEY`) がないとき (fork や鍵の未登録) は、メモの候補を飛ばして、ニュースだけで続けます。失敗にはしません。

#### 鍵を作って登録する

```bash
openssl rand -base64 32
```

出力 (base64 の 32 バイト) を、手元の `.env` の `VF_INBOX_KEY=` と、GitHub の Secrets (`VF_INBOX_KEY`) に登録します。鍵は、コード・ログ・PR・Issue に出しません。失くすと待ち行列を復号できなくなるので、パスワードマネージャーにも控えてください (作り直したときは、`state` ブランチの `inbox/queue.enc.json` を消して、`push` し直します)。生成の workflow が選ぶ段で鍵を読めるように、workflow の env にも `VF_INBOX_KEY: ${{ secrets.VF_INBOX_KEY }}` を渡す必要があります。

#### メモを待ち行列に足す

```bash
# state の置き場 (STATE_REMOTE など) と VF_INBOX_KEY を .env に書いてから (pnpm vf は .env を読まないので、環境変数に渡す)
node --env-file=.env --import tsx src/cli/index.ts inbox push --vault <vault のパス> [--inbox <Inbox のディレクトリ名>] [--dry-run]
```

- `pnpm vf inbox push ...` でも動きますが、`.env` を読むのは上の `node --env-file` の形だけです (`pnpm vf` に使うときは、環境変数を先に export します)。
- `--inbox` の既定は `Inbox` です。`--dry-run` は、読んで数だけを出し、足しません。
- 出力は、読んだ件数・URL のあるメモの件数・足した件数だけです。題・ファイル名・URL は出しません。

#### 手元の実行で、vault から直接選ぶ

手元で台本と動画を作るときは、暗号の待ち行列を通さず、vault の `Inbox` を直接読めます。

```bash
node --env-file=.env --import tsx src/cli/index.ts generate --inbox-vault <vault のパス> [--inbox <Inbox のディレクトリ名>] [--inbox-note <ファイル名>]
```

- メモの読み方は `inbox push` と同じです (題と URL だけを使い、本文は読みません)。候補の題・説明は、URL 先の公開の情報だけです。
- `--inbox-note` を付けると、そのメモ (ファイル名で指定) の URL の題材で台本を作ります。選ぶ段は飛ばし、LLM は選定に使いません。メモの URL の公開の情報を取れなければ、ニュースへ戻らずに失敗します。
- 候補として混ぜるときは、ニュースの候補と一緒に選びます。vault は書き換えず、「使った」の印も付けません。選ばれた題材は、`selected` の記録で二度は選びません。
- GitHub Actions では使えません (環境変数 `GITHUB_ACTIONS` があると拒否します)。`generate` だけで使えます。
- 候補にする URL の数は `inbox.maxCandidates` (既定 10) までです。Inbox のファイル名の順に数えるので、多いメモがあるときは、後ろのメモは候補に入りません。

#### 手元の実行で、Claude Code (`claude -p`) を LLM にする

手元には Claude Code (契約の認証) があり、API のキーがないときは、`claude -p` を子プロセスで呼べます。

```bash
node --env-file=.env --import tsx src/cli/index.ts generate --llm claude-code [--inbox-vault <vault のパス> [--inbox-note <ファイル名>] --inbox-body]
```

- `--llm claude-code` (環境変数 `VF_LLM=claude-code` でも) を付けると、Gemini と Claude の API は呼びません。段ごとのモデルは `src/llm/models.ts` の `CLAUDE_CODE_STAGE_MODELS` (見直しの段だけ haiku、ほかは sonnet) で、設定の `llm.claudeCodeModels` (段 → モデル) で変えられます。出力が検査に落ちたときだけ、検査の誤り (引用した本文は伏せる) を添えて、同じモデルに作り直させます (回数は `llm.claudeCodeRetries`、既定 2 回で合計 3 回)。重なりで落ちたときは、前回の重なりの率と、言い換えの指示 (重なり 10% 以下が目標) も添えます。最後も落ちたら失敗です。作り直した段と理由は、ログと `script.check.json` の `retries` に残ります。
- 子プロセスは、ツールなし・セッションを残さない・ユーザーの設定を読まない指定で動かします。API のキーなどの秘密は、子プロセスの環境変数に渡しません。
- `--inbox-body` を付けると、選んだ題材のメモの本文を、台本の材料に加えます (`--inbox-vault` と `--llm claude-code` が要ります)。本文は `claude -p` の標準入力にだけ渡し、ログ・成果物・描画の入力には残しません。台本が本文を写さないよう、元の本文の写しの検査にも通します。
- GitHub Actions では使えません (環境変数 `GITHUB_ACTIONS` があると拒否します)。指定しなければ、今までの動きのままです。

## 毎日の生成と投稿

毎日、朝に動画を作り (生成)、19:00 ごろに YouTube へ非公開で上げます (投稿)。2 つを別のコマンドに分けています。

```bash
# 生成: collect → select → script → synth → render → plan (publish.json を書く)
pnpm vf generate [--dry-run] [--run-id <id>] [--from <段階>] [--to <段階>]

# 投稿: upload → record (state に published を書く)
pnpm vf publish --run-id <id> [--dry-run]
```

- **実行の ID (`runId`)**: `generate` で `--run-id` を省くと、選んだ題材から `<日付 (日本時間)>-<題材のキーのハッシュ 8 桁>` に決まります。同じ日に同じ題材でやり直すと同じ ID になり、同じ実行のディレクトリを使います。投稿は、同じ実行の ID と形式の動画がすでにあれば (`upload.json` か state の履歴)、上げ直しません。
- **`--dry-run`** (または `DRY_RUN=true`): 外へ出る処理をしません。台本と音声は決まった入力 (固定の台本・無音) を使い、投稿は送る中身を出すだけ、state にも書きません。
- **`VF_FORMATS`**: 作る・上げる形式を上書きします (例: `VF_FORMATS=landscape`)。知らない形式はエラーです。
- **state**: 投稿の履歴と星の記録は、このリポジトリの孤立したブランチ `state` に置きます。Actions では `GITHUB_REPOSITORY` と `GITHUB_TOKEN` (`contents: write`) で読み書きします。手元では `STATE_REMOTE` を指定します。どちらもなければ、dry-run 以外の `generate`・`publish` は止まります。
- **読みの報告** (`pronunciation-report.json`) と投稿の結果は、`pnpm vf summary --run-id <id>` でジョブのサマリー (`$GITHUB_STEP_SUMMARY`) に書きます。辞書にない語は、`pnpm vf dict suggest --run-id <id>` で下書きにできます。

### 実行ごとの軽い生成物を archive に残す

実行ごとに、同じ動画を後から作り直せる軽いファイルだけを、孤立したブランチ `archive` の `runs/<日付>/<runId>/` に置きます (`state` とは別のブランチです)。動画・音声・画像は置きません。置くファイルは `src/ops/archive.ts` の許可の一覧で決めます。

- 置くもの: `topic.json` (題材)、`script.json` (台本)、`script.check.json`、`script.facts.json`・`script.outline.json`・`script.draft.json`・`script.review.json` (台本の段階ごとの出力)、`pronunciation-report.json` (読みの報告)、`shorts-status.json`、`credits.json`、`render-input/render-input.json` (音声を除く描画の入力)、`publish.json`、`upload.public.json` (再開用の URL を除いた投稿の結果)、`manifest.json`。
- `manifest.json` には、コードのコミット (SHA)、設定の写し、実際に使った LLM とモデル名、音声エンジンの版と話者、Remotion の版、置いたファイルの大きさ (`files`・`totalBytes`) を書きます。1 実行あたりの大きさは `vf archive collect` のログにも出ます。
- 生成の workflow は、最後の `archive` ジョブで push します (失敗した実行も、そこまでの生成物を残します)。投稿の workflow は、投稿のあとに結果を足します。dry-run では push しません。push が競合したら、`state` と同じく取り直して再試行します。
- 手元では `ARCHIVE_REMOTE` (なければ `GITHUB_REPOSITORY` と `GITHUB_TOKEN`) に置き場所を指定します。

```bash
pnpm vf archive collect --run-id <id> --out <ディレクトリ> [--manifest]
pnpm vf archive push --run-id <id> --input <ディレクトリ> [--dry-run]
```

#### 同じ台本から動画を作り直す

```bash
# 1. manifest.json の code.sha を checkout して、依存を入れる
git fetch origin archive
git show origin/archive:runs/<日付>/<runId>/manifest.json   # code.sha を見る
git checkout <code.sha> && pnpm install --frozen-lockfile

# 2. archive の台本などを、実行のディレクトリ (既定は runs/<runId>/) に置く
mkdir -p runs/<runId>
git archive origin/archive runs/<日付>/<runId> | tar -x --strip-components=3 -C runs/<runId>
rm runs/<runId>/manifest.json   # 実行の manifest (段階の記録) と別のものなので、置かない

# 3. 音声エンジン (manifest.json の speech.engineVersion の版) を起動して、合成から作り直す
pnpm vf generate --run-id <runId> --from synth
```

`--from synth` は `topic.json` と `script.json` を読んで、音声の合成・描画・`publish.json` までを作り直します。設定は、その SHA の `config/videoforge.json` を使います (`manifest.json` の `config` と同じ内容のはずです)。

### 生成の結果を投稿に渡す

生成の実行は、結果を artifact `video-<runId>` に置きます (`publish.json`・`out/`・`manifest.json` など。音声の入力 `render-input/` は入れません)。投稿の実行は、次のコマンドで「今日 (日本時間) に成功した生成」を探して、その artifact を取ります。

```bash
pnpm vf handoff --workflow generate.yml [--run-id <id>]
```

- 見つかれば終了コード 0 で、`found`・`workflow_run_id`・`artifact_name`・`run_id` を `$GITHUB_OUTPUT` に書きます。
- 今日の成功した生成がない (artifact の保持が切れた場合も) ときは、終了コード 3 と `found=false` です。何も上げず、メールで知らせます。前の日の残りは自動では上げません (1 日に上げるのは横 1 本と Shorts 1 本まで)。
- `--run-id` を付けると、日付に関わらずその実行の artifact を探します (手動の再実行用)。
- artifact は公開のリポジトリでは誰でも取れるので、投稿の実行が残す記録は `upload.public.json` (再開用のアップロードの URL を外したもの) だけです。`upload.json` は artifact に入れません。

### 失敗の通知

生成が失敗したとき、投稿の時点で今日の成功した生成がないとき、投稿が失敗したときは、CI の中から Gmail API でメールを送って知らせます。GitHub の Issue は作りません。

```bash
pnpm vf notify --kind generate-failed|quota-exhausted|no-generation|publish-failed --workflow <名前> [--run-id <id>] [--stage <段階>] [--error-kind <種類>] [--run-url <URL>]
```

- 毎回、リフレッシュトークンからアクセストークンを取り、Gmail API の `users.messages.send` で送ります。送信元は、トークンを取った Google アカウントです。
- 環境変数 `NOTIFY_CLIENT_ID`・`NOTIFY_CLIENT_SECRET`・`NOTIFY_REFRESH_TOKEN`・`NOTIFY_TO` (宛先) が要ります。`gmail.send.self` は、トークンを取ったアカウント自身の宛てにしか送れないので、`NOTIFY_TO` には、トークンを取った本番用のアカウント自身のアドレスを入れます。足りなければ、送らずに警告だけ出して終了コード 0 で終わります (job は失敗になりません)。
- Gmail API がエラーを返したとき、トークンを取れなかったときも、終了コード 0 で、ジョブのサマリーに警告を書きます。
- 件名は `[videoforge] <workflow> の失敗 (<日付 (日本時間)>)` です。本文には、workflow の名前・日付・runId・失敗した段階・失敗の種類・実行の画面の URL を入れます。
- `--error-kind` には `invalid_grant` のような短い印 (英数字と `_.-` で 64 字まで) だけを渡します。API の応答の全文や秘密の値は渡しません。URL の認証情報は伏せます。

#### 通知のトークンを取る

YouTube のトークンとは別に取ります (Gmail の権限を含むトークンは、パスワードの変更で切れるため)。OAuth のクライアントは YouTube と同じものを使えます。

1. Google Cloud で、Gmail API を有効にします。
2. 「OAuth 同意画面」の「データアクセス」に、スコープ `https://www.googleapis.com/auth/gmail.send.self` (自分へのメールの送信) を足します。公開ステータスは「本番環境」のままにします。スコープを足すと審査を勧める案内が出ますが、自分用なので申請しません。
3. ブラウザで、次の URL を開いて許可します (`<CLIENT_ID>` は OAuth クライアントの ID)。

   ```
   https://accounts.google.com/o/oauth2/v2/auth?client_id=<CLIENT_ID>&redirect_uri=http://127.0.0.1:8080&response_type=code&scope=https://www.googleapis.com/auth/gmail.send.self&access_type=offline&prompt=consent
   ```

4. 許可すると `http://127.0.0.1:8080/?code=...` に戻ります (ページは開けなくてかまいません)。アドレス欄の `code=` の値 (`&scope=` の手前まで) を控えます。
5. code を、リフレッシュトークンに換えます。出力にトークンが出ないよう、そのまま Secrets に渡します (`jq` と `gh` が要ります)。

   ```bash
   curl -s https://oauth2.googleapis.com/token \
     -d client_id="$NOTIFY_CLIENT_ID" -d client_secret="$NOTIFY_CLIENT_SECRET" \
     -d code="<code>" -d redirect_uri=http://127.0.0.1:8080 -d grant_type=authorization_code \
     | jq -r .refresh_token | gh secret set NOTIFY_REFRESH_TOKEN --env notify
   ```

6. Environment `notify` に、`NOTIFY_CLIENT_ID`・`NOTIFY_CLIENT_SECRET`・`NOTIFY_TO` も登録します (`gh secret set <名前> --env notify`)。通知の job だけが、この Environment の Secrets を読みます。`NOTIFY_TO` は、手順 3 で許可したアカウント自身のアドレスにします。
7. 同意画面は本番環境なので、リフレッシュトークンは 7 日では切れない見込みです (YouTube のトークンと同じく、通しの確認で確かめます)。Gmail の権限を含むトークンは、Google アカウントのパスワードを変えると切れます。切れたら手順 3 からやり直します (メールが届かなくなったら、ジョブのサマリーの警告を見ます)。

別のアドレスで受け取りたいときは、本番用の Gmail で転送のフィルタを作ります。

1. Gmail の「設定」→「メール転送と POP/IMAP」→「転送先アドレスを追加」で、受け取りたいアドレスを入れます。
2. 転送先に確認のメールが届くので、そこにあるリンクで承認します (承認するまで転送には使えません)。
3. 「フィルタとブロック中のアドレス」→「新しいフィルタを作成」で、「件名」に `[videoforge]` を入れ、「フィルタを作成」→「次のアドレスに転送する」で、手順 2 のアドレスを選びます。

### 手動で投稿する

19:00 に間に合わなかったとき、または投稿が失敗したときの手順です。YouTube への投稿は、必ず非公開です。公開は、人が YouTube Studio で行います。

1. 通知のメール (またはワークフローの実行の画面) で、何が起きたかを確かめます。
2. **生成がなかった・失敗した**: Actions の `generate` を `workflow_dispatch` で動かします。`run_id` を空にすると、新しく題材を選びます。途中まで済んでいる実行を直すときは、その `run_id` と `from_stage` を指定します。
3. **投稿だけが失敗した**: Actions の `publish` を `workflow_dispatch` で、`run_id` を指定して動かします。動画の ID が記録済みの形式は上げ直さないので、同じ `run_id` で何度動かしても二重に上がりません。
   - `invalid_grant` のときは、リフレッシュトークンを取り直して Secrets を直してから動かします (`pnpm auth:youtube`)。
4. 動かす前に中身だけ見たいときは、`publish` の入力 `dry_run` を有効にします (YouTube へは何も送りません)。
5. 動画が上がったら、YouTube Studio で内容を確かめ、公開するかを決めます。
6. 記録だけが失敗したとき (動画は上がっている) も、`publish` を同じ `run_id` で動かし直してください。動画を 1 本上げるたびに、state の `history.json` へ `uploaded` (動画の ID つき) を先に書くので、新しい実行は上がっている形式を飛ばし、ない形式 (本編だけ上がって Shorts がない、など) だけを上げます。記録の段階は、その ID で `published` にします。何度動かしても結果は同じです。`history.json` を手で直すのは、`uploaded` を書く前に落ちた (上がったのに履歴がない) ときだけです。YouTube Studio で動画の ID を確かめ、`state` ブランチの `history.json` に、その題材 (`key`)・`runId`・動画の ID の `uploaded` の 1 件を人が足してから、`publish` を動かし直します。記録されていない題材は、次の日に選び直されることがあります。

## 声の試聴

どのエンジンのどの声を使うかを、手元の PC で聞き比べる道具です。VOICEVOX ENGINE と AivisSpeech Engine は、どちらも VOICEVOX 互換の HTTP API なので、同じアダプター (`src/speech/client.ts`) で扱います。先にエンジンを起動してから、`pnpm vf voices ...` を実行します。エンジンが動いていないときは、起動の方法を表示して止まります。

### エンジンの起動

| エンジン    | 既定のポート | Docker (公式の CPU 版)                                             | アプリ                 |
| ----------- | ------------ | ------------------------------------------------------------------ | ---------------------- |
| VOICEVOX    | 50021        | `docker run --rm -p 50021:50021 voicevox/voicevox_engine:cpu-<版>` | VOICEVOX を起動する    |
| AivisSpeech | 10101        | 下の例                                                             | AivisSpeech を起動する |

- VOICEVOX の `<版>` は、本番と同じ値にします (PoC は `cpu-0.26.2`)。タグは Docker Hub の `voicevox/voicevox_engine` で確かめます。
- AivisSpeech の Docker は、モデルとキャッシュを残すために、データのディレクトリをマウントします。コンテナは一般ユーザー (uid 1000) で動くので、先にホスト側で作って所有者を合わせます。

  ```bash
  mkdir -p ~/.local/share/AivisSpeech-Engine
  docker run --rm -p 10101:10101 \
    -v ~/.local/share/AivisSpeech-Engine:/home/user/.local/share/AivisSpeech-Engine-Dev \
    ghcr.io/aivis-project/aivisspeech-engine:cpu-latest
  ```

  `cpu-latest` は試すときの指定です。本番で使うときは、`ghcr.io/aivis-project/aivisspeech-engine` のタグから版を選んで固定します。

- アプリで動かすときは、アプリを起動するだけで、同じポートでエンジンが動きます。別のポートや別の PC のときは `--voicevox-url`・`--aivisspeech-url` で指定します。
- **Style-Bert-VITS2 系のモデルを AivisSpeech で試す**: AivisSpeech Engine が読むのは AIVMX (`.aivmx`、ONNX 形式) です。AIVM (`.aivm`、Safetensors 形式) は、[AIVM Generator](https://aivm-generator.aivis-project.com/) で AIVMX に変えます。入れ方は 2 つです。
  - アプリの画面からモデルを追加する (いちばん簡単)。
  - `.aivmx` を、モデルのディレクトリに置く。Linux は `~/.local/share/AivisSpeech-Engine/Models` (Docker では、上のマウントのホスト側の `Models`)、macOS は `~/Library/Application Support/AivisSpeech-Engine/Models`、Windows は `%APPDATA%\AivisSpeech-Engine\Models`。置いたら、エンジンを再起動します。実際の場所は、エンジンの起動のログの `Models directory:` に出ます。

  入れたモデルは、`pnpm vf voices list --engine aivisspeech` に話者とスタイルの ID で出ます。モデルごとの利用規約とクレジットの要否は、配布元で確かめます。

### コマンド

```bash
pnpm vf voices list [--engine voicevox|aivisspeech]
pnpm vf voices audition --voices 3,2 [--engines voicevox,aivisspeech] [--dict on|off|both] [--repeat 3] [--speed 1.0]
pnpm vf voices say "pnpm の CLI を試す" --engine voicevox --voice 3 --dict both
```

- `list`: 話者とスタイルの ID を表で出します。`--engine` を省くと、動いているエンジンすべてです。
- `audition`: `--voices` は、`list` の ID の並びか `all` です。台本は、既定では `fixtures/audition/default.json` (技術の用語を含む 5 文、30 秒ほど) です。`--text "<文>"` か `--script <パス>` で変えられます。
- `say`: 辞書を直しながら、1 文だけ確かめます。
- `--dict`: `off` は空のユーザー辞書、`on` は `config/pronunciation.json` の辞書 (`--dictionary <パス>` で変更) で合成します。既定の `both` は両方を作り、隣に並べます。ユーザー辞書は、始めに退避し、終わったら (途中で失敗しても) 元に戻します。元に戻せなかったときは、退避した内容を出力先に `user-dict-backup-<engine>.json` として残します。
- 出力は `audition/<日時 (日本時間)>/` です (`--out` で変更)。`audition/` は git に入りません。
  - `*.wav`: `<engine>__<話者>-<スタイル>__<ID>__<文の ID>__<dict|nodict>.wav`
  - `results.csv`: 先頭の `#` の行に、この PC の CPU とコア数。続いて、声・文・辞書の有無ごとの字数・音声の秒数・合成の秒数・RTF
  - `index.html`: ブラウザで開くと、文ごとに声を並べ、辞書なし・ありを隣に置いた表で聞き比べられます
- RTF は、合成の秒数 ÷ 音声の秒数 (小さいほど速い) です。声ごとの最初の 1 回は、モデルの読み込みを含む温めなので、測らずに捨てます。`--repeat` の回数だけ合成した中央値を使います (既定 1)。手元の PC の値で、Actions の速さではありません。

## Shorts の長さ

Shorts は、1 分以内です (目標 50 秒・上限 58 秒。上限は 60 秒を超えられません)。`config/videoforge.json` の `timeline` で変えます。

- `shortsTargetMs`: 目標の長さ (ミリ秒)。既定は 30000。
- `shortsMaxMs`: 上限 (ミリ秒)。既定は 35000。`shortsTargetMs` 以下にはできません。
- `charsPerSecond`: 声の話す速さ (文字/秒)。既定は 5 (春日部つむぎ、話速 1.0 のおよその値。青山龍星もほぼ同じ速さ)。

台本の生成では、目標の長さ × `charsPerSecond` (既定は 150 字) を、つかみ・締めを含む字数の目安としてモデルに伝え、その字数に収まる節を選ばせます。つかみは、冒頭の 2〜3 秒で題材が分かる一言です。音声を合成したあとの長さが上限を超えたときは、選んだ節の後ろのセリフから外して収めます。声や話速を変えたら、`charsPerSecond` を見直してください。

## 声の変え方

声は `config/videoforge.json` の `speech.voices.narrator` の 1 か所で決まります。

1. エンジンを起動し、`pnpm vf voices list` で話者とスタイルの ID を調べる。
2. `styleId` (ID) と `characterName` (概要欄のクレジットに書く名前) を書き換える。
3. AivisSpeech に替えるときは、`speech.engine` も `aivisspeech` にする。
4. 使うキャラクター (モデル) の利用規約とクレジットの要否を、配布元で確かめる。

今の声は、VOICEVOX の青山龍星 (ノーマル、`styleId` 13) です。概要欄に `VOICEVOX:青山龍星` のクレジットを入れます (動画の中には出しません)。

### 声の調子と読みの辞書

- **抑揚**: `speech.intonation` (既定 1.2) を、合成のたびに AudioQuery の `intonationScale` として渡します。1 にするとエンジンの既定のままです。話速 `speech.speed` も同じ扱いです。
- **読みの辞書**: `config/pronunciation.json` の `dict` の語は、音声の合成の初めに、エンジンのユーザー辞書へ登録してから合成します。エンジンのユーザー辞書の中身は、合成の前に退避し、終わったら (失敗しても) 元に戻します。登録は毎回やり直すので、毎回新しいエンジンになる CI でも、手元で同じ語が残っていても同じに動きます。登録に失敗したときは、警告をログに出して、辞書なしで合成を続けます。
- 数字と単位 (例: 「6億5800万」) は、辞書に入れると文全体が 1 つのアクセント句にまとまって不自然になるので、入れません。
- **1 文の長さ**: `script.sentenceChars` (既定 40) を、台本のプロンプトに「1 文はこの字数ほどまで。長いときは 2 文に割る」と伝えます。長い文は聞き取りにくいためです。

## 処理時間の計測 (PoC)

音声の合成 (VOICEVOX ENGINE) と、4 分前後の動画 (1920×1080・30fps) の描画に何分かかるか、最大のメモリがどれだけかを測ります。題材は架空の台本 (`scripts/poc/sample-script.ts`、約 1,400 字) です。描画は、計測用の仮の Composition (単色の背景・見出し・字幕・音声) を Remotion で動かします。

必要な物: Docker (VOICEVOX を動かすとき)、Linux か macOS (メモリの測定に `ps` を使う)。

```bash
pnpm install
pnpm poc:measure                      # 合成 + 描画。結果は runs/poc/result.json
pnpm poc:measure --skip-voicevox      # Docker なし。無音で描画だけを測る
pnpm poc:measure --concurrency 2      # Remotion の並列数を指定する
pnpm poc:measure --help               # すべてのオプション
```

初回は、Remotion が使う Chrome Headless Shell と、VOICEVOX のイメージ (公式の CPU 版) を取得するので時間がかかります。この取得の時間も結果に出る (`browserMs`、`pullMs`) ので、ほかの値と分けて見てください。描画の文字は、同梱の Noto Sans JP (`src/render/remotion/fonts/`、SIL OFL) で描くので、環境にフォントを入れる必要はありません。

結果の JSON (`scripts/poc/result-schema.ts`) には、環境 (CPU・コア数・メモリ)、VOICEVOX の取得・起動・合成の時間と RTF (合成の秒数 ÷ 音声の秒数)、描画のバンドル・描画の時間、出力の大きさ、最大のメモリが入ります。メモリは、描画ではこのプロセスと子プロセスの RSS の合計 (共有のページを重ねて数えるので、実際より多めに出る)、VOICEVOX ではコンテナの使用量です。

### コア数を絞って測る

標準の runner が 4 vCPU で、非公開の 2 vCPU の値は、同じ workflow の `runs-on` では比べられません。手元で近い値を見るには、コアを絞ります。

```bash
taskset -c 0,1 pnpm poc:measure --concurrency 1 --voicevox-cpus 2 --out runs/poc/result-2core.json
```

`taskset` は計測のプロセスと子プロセス (Remotion・Chrome・FFmpeg) を 2 コアに絞ります。VOICEVOX のコンテナは別の cgroup なので、`--voicevox-cpus` で別に絞ります。結果の `environment.availableParallelism` に、使えたコア数が出ます。

### 描画だけを動かす

`vf render` は、`render-input.json` と `audio/` のあるディレクトリから mp4 を描きます (計測の作業ディレクトリ `runs/poc/work` が、そのまま使えます)。

```bash
pnpm vf render --input runs/poc/work --out out.mp4
```

## プライバシー ポリシー

[PRIVACY.md](PRIVACY.md) を見てください。
