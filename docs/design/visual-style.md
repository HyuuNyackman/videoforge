# 設計メモ: 動画の見た目の方針 (サイバー・光・動き・サムネイル)

- 状態: 案 (持ち主の判断を待つ)。§17 の決定を受けて、実装の Issue に分ける
- 書いた日: 2026-12-02
- 関係: [設計メモ (全体)](videoforge.md) §8・§14.1、[ADR 0001](../adr/0001-language-and-rendering.md) の追記 (PoC の計測)
- モック: [`visual-style/`](visual-style/) の PNG 6 枚 (§16)。作ったコードは `scripts/mock/` (本番の描画 `src/render/` は変えていない)

外部の仕様 (Remotion のパッケージ、YouTube の画面の部品の位置、アイコン集のライセンス) は 2026-12-02 に確かめた値。実装のときに、使う版の公式のドキュメントで見直す。

## 1. 目的と、最初の本番の動画で見えたこと

最初の本番の動画 (横 約 2 分、Shorts 約 46 秒) を見た持ち主の要望は次の 4 つ。

1. もっとサイバーな感じと、bloom (光のにじみ) が欲しい
2. 画面の動きが少ない。もっと視聴者を引きつけたい
3. サムネイルをもっと盛って引きつけたい。アイコンを入れたい
4. いろいろな動画を参考にしてほしい

動画と描画の入力を見て分かったこと:

- **画面が変わるのは、区間 (節) の切り替えのときだけ**。横の本編は 6 区間で、1 区間は 12〜32 秒 (平均 約 20 秒)。その間に変わるのは字幕だけで、背景も部品も止まっている。箇条書きは、区間の初めに全部の項目が出てしまう。
- 動きは「下からふわっと出る」(10 フレーム) の 1 種類だけ。場面の切り替えは、ただの切り替え (カット)。
- 背景は 2 色の斜めのグラデーションで、光・質感・奥行きがない。
- サムネイルは、題 (長い文) をそのまま 3 行で出している。アイコン・図・数字・対比がなく、スマホの一覧の大きさでは読みにくい。
- 冒頭の数秒は、題と同じ文の「タイトル」の部品で、何が面白いのかが画面から伝わらない。
- 別件の不具合: 記事のカードの説明に、HTML の文字参照 (`&#x2F;` など) がそのまま出ている。Shorts ではカードの外にはみ出している (§17 の末尾に負債として挙げる)。

## 2. 方針 (一言でいうと)

**「暗いネオンの計器盤 (HUD)。光は要所だけに当て、画面はセリフごとに変える」**

- 暗い紺〜黒の地に、遠近のあるグリッドの床と地平の光。走査線と周辺の減光で、画面の質感を出す。
- 光 (グロー) は、主の強調 (見出しの語・数字・今の項目・アイコン) だけに付ける。本文と字幕には付けない。全部を光らせると、読めず、描画も重い。
- 動きは「セリフごとに何かが変わる」。箇条書きは 1 セリフで 1 項目を出し、今の項目を光らせる。数字は数え上げ、棒はのびる。
- 特定のチャンネルの見た目は写さない。§3 以降の要素 (ネオンの配色、HUD の枠、キネティック タイポグラフィ、章の進み具合) を組み合わせて、このチャンネルの見た目にする。

## 3. 色のトークン

テーマは、色だけを差し替える (今と同じ)。4 種とも暗い地にし、明るいテーマ (`light`) はやめる案 (§17-1)。題材のキーでテーマを決める今の仕組みは残す。

| トークン | 役目 | cyan (既定) | lime | violet | amber |
| --- | --- | --- | --- | --- | --- |
| `base` | 背景の地 | `#05060f` | `#04090a` | `#07040f` | `#0a0604` |
| `baseGlow` | 背景の中央の明かり | `#0d1640` | `#0b2a26` | `#24104a` | `#3a1a08` |
| `primary` | 主の強調 (見出し・枠・光・進み具合) | `#00e5ff` | `#3dffa8` | `#b78cff` | `#ffb23d` |
| `secondary` | 副の強調 (アイコンの輪・対比の片側) | `#ff3df2` | `#00c8ff` | `#00e5ff` | `#ff3d7f` |
| `warn` | 数字・字幕の強調語・注意 | `#ffd23d` | 同じ | 同じ | 同じ |
| `text` | 本文 | `#eef7ff` | `#effff8` | `#f6f0ff` | `#fff6ec` |
| `muted` | 弱い文字 (ラベル・注記) | `#8fa3c8` | `#8fbfb0` | `#a99cc8` | `#c8aa8f` |
| `panel` | パネルの面 (半透明) | `rgba(10,18,44,.78)` | `rgba(6,26,24,.78)` | `rgba(24,12,48,.78)` | `rgba(40,20,8,.78)` |

読みやすさの決まり:

- `base` に対するコントラスト比 (WCAG の式で計算): `primary` 7.9〜15.3、`secondary` 6.0〜13.2、`warn` 約 14、`text` 18 以上、`muted` 7.9 以上。どれも 4.5 (本文の目安) を超える。
- 光の色の上に文字を置かない (光るのは文字と枠の側)。色の付いた面に文字を置くときは、`base` の色の文字にする (章の番号のラベル)。
- 字幕は白 (`text`) で、光らせない。強調の語だけ `warn` にする。
- 1 画面で強調の色は 2 つまで (`primary` と、`secondary` か `warn` のどちらか)。

## 4. 光 (bloom・グロー) の表現

「光のにじみ」は、3 つのやり方を比べ、描画の時間を測った (§14)。

| やり方 | 見た目 | 描画の時間 (今の見た目との比) | 採るか |
| --- | --- | --- | --- |
| A. 要素ごとのグロー (`text-shadow` 3 層、`box-shadow` 2 層、アイコンの `drop-shadow` 2 層) | 光る文字・枠。にじみは要素のまわりだけ | 背景を含めて 約 1.9 倍 | **採る** |
| B. 画面全体の bloom (同じ場面をもう一度描き、`filter: blur()` + `mix-blend-mode: screen` で重ねる) | 画面全体がにじむ。いちばん「bloom らしい」 | 約 12 倍 | 採らない (4 分の本編で 1 時間近い) |
| C. `@remotion/effects` の `glow()` などの WebGL の効果 | B に近い | 測っていない | 今は採らない |

- A の決まり: グローは 56px 以上の文字・枠・アイコンだけ。層は 3 つまで (`scripts/mock/tokens.ts` の `textGlow`・`boxGlow`)。グローの強さを毎フレーム変える (明滅) のは、アイコンの輪など 1 画面に 1 つまで。
- C を採らない理由: `@remotion/effects` の多くは WebGL2 を使い、描画のときに `chromiumOptions.gl` を `angle` にする必要がある。GPU のない GitHub Actions の runner では `angle` は失敗し、GPU のない機械には `swangle` が勧められているが「遅いかもしれない」とある。必要になったら、別の Issue で `swangle` の速さを測ってから決める。
- 画面全体の「にじみ」の雰囲気は、背景の地平の光と、周辺の減光で足す (§5)。

## 5. 背景

モックの背景 (`scripts/mock/parts.tsx` の `NeonBackground`) は、次を重ねたもの。

1. 地の色 `base` と、中央の明かり (`radial-gradient`、`baseGlow`)
2. 上半分の薄いグリッド (80px の升目、`primary` の 6%)
3. 遠近の床のグリッド (`perspective` + `rotateX(62deg)`)。ゆっくり手前に流れる (1 フレームに 1.2px)
4. 地平の光の線 (`primary`、外に `secondary` のにじみ)。横では見出しにかからない高さ (画面の 64%)
5. 走査線 (4px ごとに 2px の暗い線)
6. 周辺の減光 (`radial-gradient`)

- ノイズ (粒子) は、静止画では効果が小さく、毎フレーム変えると重いので、入れない。入れるなら画像にして重ねる。
- **背景を画像にする案**: 背景 (1〜6) を、描画の初めに `renderStill` で 1 枚の画像にし、各フレームではその画像を置くだけにすると、描画は今の見た目の 約 1.15 倍で済む (§14)。床の流れは、画像の `transform: translateY` で出す (未計測)。まず CSS のまま実装し、描画の時間が目安 (§14) を超えたら画像にする。

## 6. 文字

- 和文: 今の Noto Sans JP (可変、OFL) のまま。見出しは 800〜900、本文と字幕は 700。
- 英字のラベル (章の番号 `03/06`、`NEXT`、種類のタグ): 字間を広げた大文字 (`letter-spacing: 0.18em`)。等幅のフォントがあるとさらにサイバーな感じになる。同梱するなら OFL の等幅 (JetBrains Mono、Noto Sans Mono など) を `fonts/` に足す (§17-6)。コードの部品にも使える。
- 大きさ (横 1920×1080 の px): 冒頭のつかみ 120〜150、数字 220〜260、見出し 52、箇条書き 56、字幕 52 (2 行まで)、ラベル 26〜30。
- キネティック タイポグラフィ: 冒頭と強調の語は、語 (文節) ごとに `spring` で入れる (8 フレームずつずらす)。1 行に 2 語まで。読める時間 (1 語 0.3 秒以上) を残す。
- 字幕の強調: 台本で強調の語を指し (例: `[[小さな定義ファイル]]`)、`warn` の色にする (§15)。1 セリフで 1 か所まで。

## 7. アイコン

### 7.1 出所 (オープンのアイコン集)

| 候補 | ライセンス | 数 | 向き・不向き |
| --- | --- | --- | --- |
| **Lucide** (推す) | ISC (Feather 由来の部分は MIT)。商用可。配る元のコードに著作権表示と許諾の文を残す。動画の画面に表記は要らない | 約 1,500 | 線の太さが揃い、ネオンの線の光と合う。React の部品 (`lucide-react`) か、SVG の形を写して使える |
| Tabler Icons | MIT | 約 5,000 | 数が多い。線のアイコンで Lucide と似る。足りないときの予備 |

- モックは Lucide (lucide-static v0.460.0) の形を `scripts/mock/icons.tsx` に写し、ファイルの頭にライセンスの文を入れた。本番も同じく、使うアイコンだけを写すか、`lucide-react` を依存に足す (§16 の Issue で決める)。
- 台本 (LLM) には、アイコンの名前を**決まった一覧 (30〜40 個) から**選ばせる。一覧にない名前は Zod で落とし、部品の種類ごとの既定のアイコンにする。一覧の例: `zap` (速い)、`gauge` (性能)、`coins` (費用)、`shieldAlert` (安全・注意)、`triangleAlert` (注意)、`box` (パッケージ)、`download` (入手)、`cpu` (計算)、`server` (運用)、`sparkles` (新しい)、`gitBranch`、`code`、`database`、`cloud`、`lock`、`bug`、`rocket`、`scale` (比較)。

### 7.2 企業やサービスのロゴを使うか (持ち主の判断)

今の設計メモ (§14.1) は「スクリーンショット・ロゴ・OG 画像は使わない」と決めている。ロゴを使うなら、この決定を変えることになる。

| | 内容 |
| --- | --- |
| 利点 | 何の話かが一目で分かる (サムネイルで特に効く)。Simple Icons は約 3,000 のブランドの SVG を CC0 で配っていて、取り込みやすい |
| 注意点 | CC0 は絵の著作権の放棄で、**商標の権利は放棄・許諾されない** (CC0 の本文にそう書いてある)。ロゴは商標で、会社ごとに使い方の決まり (色・余白・改変の禁止・「提携していると誤解させない」) がある。自動の生成で、題材ごとに決まりを確かめるのは難しい。LLM がロゴを選び間違えると、別の会社を指す誤りになる。サムネイルのロゴは、その会社の公式の動画と誤解されるおそれがある |
| 案 | (1) 使わない (推す。今の決定のまま。アイコンと題材の名前の文字で表す)。(2) 一覧に入れた、使い方の決まりを人が確かめたロゴだけを使う。(3) Simple Icons から自動で使う (採らない方がよい) |

## 8. 部品ごとの見た目と動き

入り (出てくるとき)・出 (消えるとき)・強調 (セリフに合わせて目立たせる) の決まり。フレームは 30fps。

| 部品 | 見た目 | 入り | 出 | 強調 |
| --- | --- | --- | --- | --- |
| 上の帯 (共通) | 章の番号 `03/06` (`primary` の面)、見出し (弱いグロー)、右に題材の種類のタグ (アイコン + `secondary` の枠) | 見出しが左から 12 フレームで | 場面の切り替えに任せる | なし |
| `title` (冒頭・まとめ) | 大きなアイコンの輪 (左) + 2 行の大きな語 (2 行目を `primary` で光らせる) | 輪が回りながら拡大、語が 8 フレームずつ `spring` で。2 行目は入りの 6 フレームだけ色ずれ (グリッチ) | 切り替えに任せる | 輪の光をゆっくり明滅 (sin、周期 約 1.7 秒) |
| `repoCard` / `articleCard` | パネル + 種類のアイコン、題、説明 (2 行まで)、事実のチップ (星・言語) | パネルが下から、チップが 4 フレームずつ | 同上 | セリフで触れた事実のチップを光らせる (台本で指す。§15) |
| `bullets` | 項目ごとのパネル。左にアイコンの四角、右に短いラベル (`速い` など) | **1 セリフで 1 項目**。左から `spring` + 6 フレームの色ずれ。まだの項目は点線の枠だけ (予告) | 済んだ項目は暗くする (55%) | 今の項目は枠を光らせ、四隅に括弧、1.02 倍、ラベルを `warn` |
| `code` | 端末の窓 (上に 3 つの点と言語名)、等幅、行番号 | 行ごとに打ち込むように (1 行 3 フレーム、上限 30 フレーム) | 同上 | セリフで触れた行を `primary` の帯で塗る |
| `compare` | 2 列のパネル (`secondary` と `primary`)、中央に `VS` | 左右から寄る | 同上 | 行をセリフごとに 1 行ずつ出す |
| `stat` | 大きな数字 (`warn`、強いグロー) + ラベル。比べる値があれば横の棒 | 数字を 30 フレームで数え上げ、棒が `spring` でのびる | 同上 | 数字の光の明滅 |
| 字幕 | 下の帯。暗い板 (72%) と上の細い線。2 行まで | 5 フレームで薄く出る (今と同じ) | すぐ消える | 強調の語を `warn` |
| 進み具合 | 下の端の、章ごとに区切った帯。今の章を光らせる | — | — | — |

- 動きはすべて `useCurrentFrame()` と `interpolate()` / `spring()` で作る。CSS の `transition` や `animation` は描画でちらつくので使わない (Remotion の決まり)。
- 数え上げは、値が数として読めるとき (`3.2 倍`、`9 割`) だけ。読めない値はそのまま出す。

## 9. 場面の切り替え

- 区間の切り替えに、10〜12 フレームの「スキャン」(光る横線が上から下へ走り、通ったところから次の場面に替わる) か「グリッチ」(色ずれと横のずれを 6 フレーム) を重ねる。同じ動画で 2 種までにし、交互に使う。
- **音声のタイミングを変えないため、切り替えは「重ねる」形にする**。`@remotion/transitions` の `TransitionSeries.Transition` は 2 つの場面を重ねて全体を短くするので、音声のタイムラインとずれる。`TransitionSeries.Overlay` (4.0.415 から) は時間を変えずに切れ目に重ねられるので、こちらを使う。または、各区間の頭と終わりの数フレームを、部品の側の入り・出の動きで作る。
- `@remotion/light-leaks` は 5.0 で配られなくなり、後継の `lightLeak()` は WebGL を使う (§4 の C と同じ理由で今は使わない)。

## 10. テンポの決まり

調べた資料の数字 (何秒ごとに画面を変えるか) は、5〜10 秒・8〜12 秒・30〜60 秒と幅があり、公式の根拠はない。YouTube Studio の「最初の 30 秒の維持率」で見て直す前提で、次を初めの値にする。

- **冒頭の 3 秒**: 挨拶をせず、つかみの一言 (何がすごいか・何が変わるか) を、大きな語とアイコンで出す。題材の名前は 2 行目か、つかみの後。
- **画面の何かが、3〜6 秒ごとに変わる**: 1 セリフ (今の台本で 4〜8 秒) に 1 つの変化 (項目が出る・強調が移る・数字が出る・行が塗られる)。
- **同じ部品の画面は 20 秒まで**。区間が 20 秒を超えるときは、部品の中で段 (項目・行) を進める。進めるものがない部品 (`title`・カード) は、20 秒を超えないよう台本で区間を分ける。
- 背景はいつもゆっくり動く (床のグリッドの流れ)。止まった画面に見えないようにする。
- **効果音**: 区間の切り替えにだけ、小さな「シュッ」(whoosh) を 1 つ。音量は BGM より下 (ナレーションの -18dB 前後)。項目の入りごとに鳴らすのは多すぎるので、しない。音源は CC0 (Kenney の Interface Sounds・UI Audio) を `assets/` に置き、描画の入力の外からは取らない (描画はネットワークに依らない)。入れるかは持ち主の判断 (§17-5)。既定は無し。

## 11. 画面の配置の決まり (字幕の領域と、パネルの領域を分ける)

### 11.1 横 (1920×1080)

| 領域 | y (px) | 中身 |
| --- | --- | --- |
| 上の帯 | 52〜130 | 章の番号・見出し・種類のタグ |
| パネルの領域 | 170〜790 | 部品。この中で縦の中央に置く。はみ出すときは文字を小さくするか、段に分ける |
| 字幕の帯 | 818〜1036 | 字幕 (52px、2 行まで)。パネルはここに入れない |
| 進み具合 | 1070〜1080 | 章ごとの帯 |

左右の余白は 96px。字幕とパネルの重なりは VFG-73 で直しているので、この表をそちらの値と揃える。

### 11.2 Shorts (1080×1920)

| 領域 | y (px) | 中身 |
| --- | --- | --- |
| 上の余白 | 0〜200 | YouTube の検索・メニューが重なる。大事なものを置かない |
| つかみの語 | 210〜620 | 2〜3 行の大きな語 (108〜124px) |
| パネルの領域 | 640〜1230 | 部品 1 つ (数字・アイコン・短い箇条書き 3 つまで) |
| 字幕の帯 | 1260〜1480 | 字幕 (56px、2 行まで) |
| 下の余白 | 1480〜1920 | YouTube の題・チャンネル名・音の表示が重なる。何も置かない |

右の 150px は、高評価などのボタンが重なるので、文字を置かない。どの資料も「機種で位置が違う」とし、値もそろっていない (下の余白を 400〜670px とするものがある)。実機の Shorts で 1 回確かめる (§17、`human:task`)。

## 12. Shorts の構図

- 1 本 30 秒前後 (別の Issue で短くする) に、場面は 3〜4 つ。1 場面 7〜10 秒。
- 上につかみの語を常に出し続け (動画の主題が途中から見た人にも分かる)、中の部品を替えていく。
- 部品は Shorts 用に絞る: 数字 (`stat`)、アイコン + 1 行、3 項目までの箇条書き。表 (`compare`) とコードは、縦では小さくなるので使わない。台本で Shorts の節を選ぶときに、これらの部品を避ける。
- 字幕は横より大きく (56px)、1 行 15 字まで。

## 13. サムネイルの型

決まり: 1280×720。文字は 2 行・合わせて 12 字まで (一覧の大きさで読める数。資料では 3〜5 語)。太い字 (900) に暗い縁取り。強調の語を 1 つ光らせる。題材の長い題はサムネイルに出さない (題は動画の題名に出る)。

| 型 | 構図 | 向く題材 | モック |
| --- | --- | --- | --- |
| A. 語 + アイコン | 左に 2 行の大きな語 (2 行目を光らせる)、右に大きなアイコンの輪。左上に種類のタグ (`注目の CLI`) | どれにも使える (既定) | [thumbnail-icon.png](visual-style/thumbnail-icon.png) |
| B. 数字 | 中央に大きな数字 (`10倍`・`無料`・`1.2万★`)、上に短い語、角にアイコン | 星の数・速さ・値段など、数字が売りのとき | (作っていない。A の語を数字に替えた形) |
| C. 対比 (VS) | 上に結論の語、左右に 2 つのパネル (`secondary` と `primary`) と値、中央に `VS` | 「従来 vs 新しいもの」 | [thumbnail-versus.png](visual-style/thumbnail-versus.png) |

- 表情 (人の顔) の代わりに、大きなアイコンの輪と、強い色の対比 (シアンとマゼンタ) で目を引く。
- サムネイルの語 (12 字まで)・型・アイコン・数字は、台本の生成で LLM に出させる (§15)。出せないときや検査に落ちたときは、型 A で、語は区間の見出しから作る。
- 数字は台本・出典にある値だけを使う (§15 の検査)。サムネイルで誇張しない (量産のポリシー、設計メモ §8)。

## 14. 描画の時間の見込み

### 14.1 手元の計測

`scripts/mock/render.ts --bench` で、同じ内容の 10 秒 (300 フレーム、1920×1080、h264、並列数は既定) を 4 つの見た目で描いた。手元 (Intel Core i7-9750H、8 論理コア、WSL2) で 2 回。

| 見た目 | 1 回目 | 2 回目 | 平均のフレーム/秒 | 今の見た目との比 |
| --- | --- | --- | --- | --- |
| 今の見た目に近いもの (`bench-plain`) | 7.3 秒 | 7.5 秒 | 40.4 | 1.0 |
| ネオン (CSS のグリッド・走査線・グロー・動く床・項目の動き) (`bullets`) | 15.0 秒 | 13.7 秒 | 20.9 | 約 1.9 |
| ネオン、背景を画像にしたもの (`bench-baked`) | 8.3 秒 | 8.8 秒 | 35.3 | 約 1.15 |
| ネオン + 画面全体の bloom (`bench-bloom`) | 87.3 秒 | 89.3 秒 | 3.4 | 約 12 |

### 14.2 Actions (公開のリポジトリ、4 vCPU) での見込み

ADR 0001 の PoC では、単色の背景と字幕だけの 4 分 24 秒 (7,935 フレーム) が 268.8 秒 (約 30 フレーム/秒) だった。PoC の手元の値 (45 フレーム/秒) と比べると、`bench-plain` は PoC の約 1.1 倍重い。これを掛けて、4 分 24 秒の本編を見積もる。

| 見た目 | 本編 (4 分 24 秒) | Shorts (30 秒) | 判断 |
| --- | --- | --- | --- |
| 今の見た目 | 約 5 分 | 約 0.6 分 | — |
| **ネオン (CSS)** | **約 9〜10 分** | 約 1.1 分 | 目安 (本編の描画 30 分以下) に収まる。**これで始める** |
| ネオン (背景を画像に) | 約 6 分 | 約 0.7 分 | 遅いときの次の手 |
| ネオン + 画面全体の bloom | 約 60 分 | 約 7 分 | job の上限 (60 分) に届く。採らない |

- 場面の切り替えの重ね (§9) は、区間の頭の 10〜12 フレームだけなので、全体への影響は小さい見込み (未計測)。
- 毎日の job の全体は、今の約 12〜15 分 (ADR 0001) から 5 分ほど延び、20 分前後の見込み。
- 実装の後、本番のテンプレートで Actions の計測を 1 回する (§16 の Issue 7)。

## 15. 台本と描画の入力への影響

見た目を変えるには、台本 (LLM の出力) と `RenderInput` に、次を足す必要がある。`src/render/` はほかを import しないので、台本のスキーマと描画のスキーマの両方を変える。

| 足すもの | 形 (案) | 検査 | 無いときの描画 |
| --- | --- | --- | --- |
| 部品のアイコン | `bullets.items` を `{ text, icon?, tag? }` に、`title`・`stat` に `icon?` | アイコンの名前は決まった一覧 (§7.1) | 部品の種類ごとの既定のアイコン |
| 字幕の強調の語 | セリフの `emphasis?: string` (セリフの文に含まれる語) | 文に含まれること、1 つまで、10 字まで | 強調なし |
| 箇条書きとセリフの対応 | 項目を出すセリフの id (`revealAt?: lineId`)、無ければ項目 i をセリフ i で出す | セリフが区間の中にあること | 項目 i をセリフ i で。セリフが足りなければ残りを最後のセリフで |
| 冒頭のつかみ | `hook: { words: [string, string], icon }` (2 語、合わせて 16 字まで) | 字数 | 冒頭の区間の見出しと題 |
| サムネイル | `thumbnail: { layout: "icon" \| "number" \| "versus", words, icon, value?, left?, right? }` | 字数 (12 字まで)、数字は台本か出典にある値 | 型 A、語は見出しから |

- 台本のスキーマは VFG-69 で簡単にしたばかりで、項目を増やすと検査に落ちやすくなる。足す項目は**すべて省ける**ようにし、無いときは上の既定で描く。
- LLM の出力の JSON スキーマの複雑さ (Gemini の制限) は、足す前に確かめる (§16 の Issue 4 のテスト)。

## 16. 実装の Issue の分け方 (案)

依存の順。ラベル: `P` = `pipeline`、`L` = `local-heavy` (通しの描画)、`H` = `human:task`。

| # | Issue | 依存 | ラベル | 受け入れ条件 (要点) | テストの要点 |
| --- | --- | --- | --- | --- | --- |
| 1 | テーマを色のトークンに替える (ネオン 4 種) | 決定 (§17-1) | P | `Theme` を §3 のトークンに。`light` を外す (決定による)。題材のキーで選ぶ仕組みはそのまま | 全テーマで `text`・`primary`・`warn`・`muted` の `base` に対するコントラスト比が 4.5 以上 (計算するテスト)。同じキーで同じテーマ |
| 2 | 背景と画面の枠 (グリッド・地平・走査線・減光、上の帯、章の進み具合、字幕の帯) | 1、VFG-73 | P, L | §5・§11 の配置。字幕の帯とパネルの領域が重ならない。Shorts の下と右の余白に何も置かない | 配置の定数の単体テスト (領域が重ならない、余白を守る)。still を 1 枚描く確認は手元 |
| 3 | 部品の見た目と動き (§8) | 2 | P, L | 全部品にアイコン・グロー・入り・強調。箇条書きは 1 セリフで 1 項目。数字の数え上げ。CSS の transition を使わない | 「何フレーム目に何項目が出ているか」を返す関数の単体テスト。数え上げの値 (数として読める・読めない)。セリフが項目より少ないとき |
| 4 | 台本と `RenderInput` の拡張 (アイコン・強調・つかみ・サムネイル) | 3 と並べてよい | P | §15 の項目をすべて省ける形で足す。検査に落ちた項目は捨てて既定で描く。プロンプトの版を上げる | Zod の正誤 (一覧にないアイコン、文に無い強調の語、字数の超過)。省いたときの既定。LLM はモック |
| 5 | アイコンの取り込み | 決定 (§17-2・3) | P | Lucide の使う形だけを写す (ライセンスの文を付ける) か `lucide-react` を依存に。一覧の 30〜40 個 | 一覧の名前がすべて描ける。一覧と台本のスキーマの enum が一致 |
| 6 | 場面の切り替え (スキャン・グリッチ) | 3 | P, L | §9。動画の長さと音声のタイミングが変わらない | 切り替えを入れても全体のフレーム数が同じ (`timelineFrames` との比較) |
| 7 | サムネイルの型 A・B・C | 4, 5 | P | §13。12 字を超えたら型 A + 見出しに落とす。一覧の大きさ (168×94) での見え方を人が確かめる | 型ごとの選び方、字数の検査、数字が台本にない値のときに落とす |
| 8 | 描画の時間の計測 (Actions) | 3, 6 | P, L | 本番のテンプレートで 4 分の本編と Shorts を 1 回ずつ。30 分を超えたら背景を画像にする (§5) | — (計測) |
| 9 | (決定による) 効果音 | 6、決定 (§17-5) | P | CC0 の音源を同梱、区間の切り替えにだけ、音量の設定。既定は無し | 設定で無しのとき音が入らない。音源のファイルが入力の中にあること |
| 10 | Shorts の安全な領域の実機の確認 | 2 | H | 実機 (iOS・Android) で、下と右の余白の中に部品の文字がかからないこと | — (人) |

## 17. 持ち主に決めてほしいこと (重要な順)

1. **方針 (§2) とモックの見た目でよいか**。特に、明るいテーマ (`light`) をやめて、暗いネオンの 4 種にするか。
2. **企業・サービスのロゴを使うか** (§7.2)。推すのは「使わない (今の決定のまま)、アイコンと名前の文字で表す」。
3. アイコン集を Lucide (ISC) にするか、Tabler (MIT) にするか。推すのは Lucide。
4. サムネイルの型 (§13) を 3 種でよいか。サムネイルの語を LLM に作らせる (12 字まで) か。
5. 効果音を入れるか (§10)。入れるなら区間の切り替えの whoosh だけ、CC0 の音源。
6. 等幅のフォント (OFL) を同梱するか (§6)。ラベルとコードの部品のサイバーな感じが増す。
7. 描画が約 2 倍 (本編で約 10 分) に延びてよいか (§14)。

別件 (この Issue では直さない負債):

- 記事のカードの説明に HTML の文字参照 (`&#x2F;` など) がそのまま出る。題材の取得か描画の入力の組み立てで、文字参照を戻す必要がある。
- 長い説明がカード (特に Shorts) からはみ出す。行数の上限と省略が要る (§16 の Issue 3 で直してもよい)。

## 18. モック

`docs/design/visual-style/` に置いた (題材は架空の CLI「Kumo」、数字もすべて架空)。

| ファイル | 中身 |
| --- | --- |
| [landscape-hook.png](visual-style/landscape-hook.png) | 横: 冒頭のつかみ (アイコンの輪 + 2 行の大きな語) |
| [landscape-bullets.png](visual-style/landscape-bullets.png) | 横: 箇条書きの 2 項目目 (済んだ項目は暗く、今の項目は光り、次は点線の枠) |
| [landscape-stat.png](visual-style/landscape-stat.png) | 横: 数字と比べる棒 |
| [shorts.png](visual-style/shorts.png) | Shorts: つかみの語・数字のパネル・字幕 (下と右の余白を空ける) |
| [thumbnail-icon.png](visual-style/thumbnail-icon.png) | サムネイル 型 A (語 + アイコン) |
| [thumbnail-versus.png](visual-style/thumbnail-versus.png) | サムネイル 型 C (対比) |

- 作り方: `pnpm tsx scripts/mock/render.ts` で原寸の PNG を `runs/mock/stills/` に描き、容量を抑えるため 256 色に減らして (FFmpeg の `palettegen` / `paletteuse`) ここに置いた。色の帯 (グラデーションの段) が少し出るが、実際の動画では出ない。
- 計測: `pnpm tsx scripts/mock/render.ts --bench` (§14)。
- 冒頭の場面を別の見た目で描いて比べるしくみ (`--pattern`) と、11 種類の見た目の仕様は [style-patterns.md](style-patterns.md)。
- `scripts/mock/` は設計のための仮のコードで、本番の描画からは使わない。実装の Issue で `src/render/` に移したら消す。

## 19. 参考にした資料

視聴者を引きつける要素・テンポ:

- vidIQ「3 Secrets to Improve YouTube Audience Retention」 https://vidiq.com/blog/post/audience-retention-secrets-youtube/
- vidIQ「YouTube Audience Retention: What's a Good Rate and How to Improve It?」 https://vidiq.com/blog/post/increase-audience-retention-youtube/
- Search Engine Land「Audience retention: How to keep video viewers hooked」 https://searchengineland.com/guide/audience-retention
- 1of10「How to Hook Viewers in the First 30 Seconds of a YouTube Video」 https://1of10.com/blog/how-to-hook-viewers-in-the-first-30-seconds-of-a-youtube-video
- AIR Media-Tech「Advanced retention editing」 https://air.io/en/youtube-hacks/advanced-retention-editing-cutting-patterns-that-keep-viewers-past-minute-8
- Linearity「Kinetic typography: the what, why, and how」 https://www.linearity.io/blog/kinetic-typography/
- Vyond「Kinetic typography」 https://www.vyond.com/blog/kinetic-typography-vyond-create-stunning-animated-text-videos
- Wyzowl「Kinetic Typography: 50+ Amazing Video Examples」 https://wyzowl.com/kinetic-typography/

サムネイル:

- vidIQ「YouTube Thumbnail Design Tips」 https://vidiq.com/blog/post/youtube-thumbnail-tips/
- TechSmith「YouTube Thumbnail Sizes: Best Practices」 https://www.techsmith.com/blog/youtube-thumbnail-sizes/
- Toptal「Thumbnail for YouTube guide」 https://www.toptal.com/creator/post/thumbnail-for-youtube-guide
- Loomly「YouTube thumbnails」 https://loomly.com/blog/youtube-thumbnails
- Buffer「How to Create Scroll-stopping YouTube Thumbnails」 https://buffer.com/resources/youtube-thumbnails/

Shorts の安全な領域:

- Google「Universal safe zones (YouTube)」 https://services.google.com/fh/files/misc/universalsafezones-youtube.pdf
- Google Ads ヘルプ「About video ad specs」 https://support.google.com/google-ads/answer/13547298
- Socialync「YouTube Shorts safe zones」 https://www.socialync.io/tools/safe-zones/youtube-shorts
- Kapwing「YouTube Shorts Safe Zones」 https://www.kapwing.com/video-editor/youtube-shorts/safe-zone

ネオン・グローと描画の重さ:

- web.dev「CSS paint times and page render weight」 https://web.dev/articles/css-paint-times
- codeincomplete「No Glow」 https://codeincomplete.com/articles/noglow
- W3C「Text shadows」 https://www.w3.org/Style/Examples/007/text-shadow.en.html

Remotion (4.0.547 に合わせて読んだ):

- Transitions / TransitionSeries / Overlay https://www.remotion.dev/docs/transitions
- Presentations https://www.remotion.dev/docs/transitions/presentations
- GPU (headless で GPU が無いと遅くなる CSS の一覧) https://www.remotion.dev/docs/gpu
- Performance https://www.remotion.dev/docs/performance
- `gl` の選び方 https://www.remotion.dev/docs/gl-options
- Effects (`@remotion/effects`) https://www.remotion.dev/docs/effects
- Light leaks (非推奨) https://www.remotion.dev/docs/light-leaks
- Noise https://www.remotion.dev/docs/noise
- `@remotion/three` https://www.remotion.dev/docs/three
- Animating properties https://www.remotion.dev/docs/animating-properties
- `spring()` https://www.remotion.dev/docs/spring
- Remotion のエージェントのスキル (`remotion-markup` の effects・sfx・text-highlights・motion-blur)

アイコン・ロゴ・音源のライセンス:

- Lucide のライセンス https://lucide.dev/license
- Lucide のリポジトリ https://github.com/lucide-icons/lucide
- Tabler Icons https://github.com/tabler/tabler-icons
- Simple Icons https://github.com/simple-icons/simple-icons (npm: https://npmjs.com/simple-icons)
- Iconify の Simple Icons (CC0 1.0) https://icon-sets.iconify.design/simple-icons/
- Kenney「Interface Sounds」(CC0) https://kenney.nl/assets/interface-sounds
- Kenney「UI Audio」(CC0) https://www.kenney.nl/assets/ui-audio
