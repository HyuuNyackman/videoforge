# 設計メモ: 見た目のパターン 11 種類 (1 枚ずつ描いて比べる)

- 状態: 案。パターン 1 だけを描いた。残りの 10 枚は、この仕様で描く
- 書いた日: 2026-12-02
- 関係: [見た目の方針](visual-style.md) (パターン 1 の元)。作るコードは `scripts/mock/` (本番の描画 `src/render/` は変えない)
- 置き場: [`style-patterns/`](style-patterns/) に `<番号>-<名前>.png` (1920×1080、256 色)

外部の値 (フォントのライセンスと入手先、CSS の重さ) は 2026-12-02 に確かめた。

## 1. 目的

持ち主は、見た目の方針のネオン HUD ([landscape-hook.png](visual-style/landscape-hook.png)) を気に入ったが、まったく違う系統とも比べたい。そこで、**同じ場面 (横の本編の冒頭) を、11 の見た目で 1 枚ずつ描いて並べる**。

- 比べるのは見た目だけ。場面の内容・配置の決まり・大きさは全パターンで揃える (§2・§3)。
- 1 パターン 1 枚。静止画だが、動画でどう動くかと、描画の重さの見込みを、仕様に書く (§5)。
- 特定のチャンネル・作品・ゲームの見た目は写さない。§8 の作例から要素 (配色の考え方、質感、部品の形) を取り、組み合わせる。

## 2. 全パターンで同じ場面の内容

見た目の方針の冒頭の場面と同じ。文字は `scripts/mock/content.ts` の `HOOK` から読み、パターンのファイルには書かない。

| 項目 | 値 | 置き方の決まり |
| --- | --- | --- |
| 題材 | 架空の CLI「Kumo」 | — |
| 章の見出し | 今日の題材 | 上の帯 |
| 章の番号 | `01/06` (`chapterLabel(1, 6)`) | 上の帯の左。進み具合 (6 区切り、今の章が 15%) を画面の下の端にも出す |
| 題材の種類のタグ | 架空の CLI (アイコン `box`) | 上の帯の右 |
| 題の上のラベル | Today's tool — Kumo | 題の上、小さく |
| 題 (2 行) | 設定ミスを / **実行前に止める** | 2 行目を強調 (大きく、強調色) |
| 主のアイコン | Lucide の shield-alert (`shieldAlert`) | 題の左か上。場面の中心 |
| 字幕 (2 行) | 設定ファイルの**間違い**を、/ 実行する前に見つけてくれる道具です。 | 字幕の帯。強調の語は「間違い」の 1 か所 |

- 静止画にするのは 45 フレーム目 (1.5 秒、入りの動きが終わったところ)。パターンで変えるときは `frame` を指定する。
- 飾りの文字 (`$ kumo check`、`FIG.01`、`STAGE 1` など) は、パターンの中で足してよい。ただし場面の意味を変えない (数字・機能を足さない)。

## 3. 共通の決まり

### 3.1 配置 (`LANDSCAPE`、`scripts/mock/common.tsx`)

| 領域 | 範囲 (px) |
| --- | --- |
| 左右の余白 | 96 |
| 上の帯 | 上から 52 |
| パネル (題・アイコン) | 縦 170〜790 |
| 字幕の帯 | 縦 818〜1036 |
| 進み具合 | 縦 1036〜1080 |

パネルの領域と字幕の帯を重ねない。背景・飾りは全面に置いてよい。

### 3.2 読みやすさ

- 字幕は 48〜56px、700 以上の太さ、2 行。字幕の文字と、その下の面 (板・帯・背景) の色のコントラスト比を 4.5 以上にする。背景が明るい・柄があるパターンは、字幕の下に板を敷く。
- 強調の語は、色だけでなく、もう 1 つの手がかり (下線、マーカー、板、太さ) を付けてよい。
- 光 (グロー)、色ずれ、手書きの崩しは、字幕に掛けない。題とアイコンだけに掛ける。

### 3.3 フォント

- 既定は Noto Sans JP (同梱済み、可変、OFL)。いつも読み込まれる。
- ほかのフォントは、Google Fonts のリポジトリにある OFL のものだけを使う (§6 の表)。描画のときにネットから読まない。`fetch-font.ts` で、場面の文字だけに絞った小さなファイル (数十 KB) を入手し、ライセンスの文 (`OFL.txt`) と一緒に置く (§4.3)。
- 本番に採ると決めたら、絞らない元のフォントを `src/render/` に入れる (この作業の外)。

### 3.4 アイコン

- 主のアイコンとタグのアイコンは、`Icon` (`common.tsx` から import) に `content.icon`・`content.tagIcon` を渡す。線の太さ・色・塗りはパターンで変えてよい。
- Lucide のほかの形が要るときは、パターンのファイルの中に SVG の形を写し、`../icons.tsx` と同じく Lucide (ISC) の形であることをコメントに書く。`icons.tsx` には足さない (3 人が同じファイルを変えるのを避ける)。
- 自分で描く絵 (ドット絵、設計図の線) は、Lucide の形を元に新しく描く。既存のゲームや作品の絵を写さない。

### 3.5 描画の重さの言い方

見た目の方針の計測 (`visual-style.md` §14) を基準に、今の本番の見た目を 1 とした見込みで書く。

| 段 | 見込み | 例 |
| --- | --- | --- |
| 軽い | 1〜1.3 倍 | 平らな色、太い枠、ずらした影 (ぼかしなし) |
| 中 | 1.3〜2 倍 | 文字のグロー 2〜3 層、遠近のグリッド、走査線 (ネオン HUD は 約 1.9 倍) |
| 重い | 2 倍超 | `backdrop-filter: blur()`、SVG のフィルタ (`feTurbulence` など) を毎フレーム、画面全体の bloom |

GPU の無い描画 (GitHub Actions) では、`filter: blur()` などのぼかしは CPU で描かれ、遅くなる ([Remotion「GPU」](https://www.remotion.dev/docs/gpu))。重い段のものは、背景を事前に画像にする (`visual-style.md` §5) か、ぼかしを使わない形に替える案を書く。

## 4. 描き方 (`scripts/mock/`)

### 4.1 しくみ

```
scripts/mock/
  content.ts        全パターンで同じ場面の内容 (HOOK) と、字幕を切る関数
  common.tsx        配置 (LANDSCAPE)、入りの動き (useEnter)、字幕の文字 (SubtitleText)、Icon
  pattern.ts        パターンの約束 (MockPattern)
  pattern-root.tsx  パターン 1 つを Composition にする (フォントの読み込みも)
  render.ts         --pattern で 1 枚描く
  fetch-font.ts     フォントを場面の文字だけに絞って入手する
  patterns/
    01-neon-hud.tsx 基準 (見本)
    <番号>-<名前>.tsx
    fonts/<名前>/   フォントと OFL.txt
```

`render.ts --pattern <id>` は、`runs/mock/patterns/entry-<id>.ts` に入口を書き、そのパターンだけをバンドルして描く。パターンの一覧に登録する作業は無い (ファイルを置くだけ)。

### 4.2 コマンド

```bash
# 一覧
pnpm tsx scripts/mock/render.ts --list
# 1 枚描く (原寸は runs/mock/patterns/<id>.png、--out には 256 色に減らした版)
pnpm tsx scripts/mock/render.ts --pattern 02-terminal --out docs/design/style-patterns/02-terminal.png
# 15 秒の横の動画 (冒頭 6 秒、切り替え、箇条書き。原寸のまま runs/pattern-videos/ に書く。音声なし)
pnpm tsx scripts/mock/render-video.ts --pattern 01-neon-hud --out runs/pattern-videos/01-neon-hud.mp4
```

256 色への変換は、Remotion に同梱の FFmpeg (`palettegen` / `paletteuse`) で行う。グラデーションに段が少し出るが、比べるには足りる。段が気になるパターン (シンセウェーブの空、グラスの背景) は、原寸の PNG も PR に添えて見てもらう。

### 4.3 フォントを足す

```bash
pnpm tsx scripts/mock/fetch-font.ts --family "M PLUS 1 Code" --weights 400,700 \
  --out scripts/mock/patterns/fonts/mplus1code
```

- 場面の文字 (`sceneCharacters()`) と ASCII だけを含むフォントを Google Fonts の CSS API の `text` の指定で受け取り、`OFL.txt` を Google Fonts のリポジトリ (`ofl/<名前>/OFL.txt`) から取る。名前が違うときは `--license-dir` で指定する。
- 飾りの文字 (`█`、`▼`、`★` など) を足すときは `--extra "█▼"`。
- 場面の文字を変えたら、フォントを入手し直す (入っていない字は、Noto Sans JP で描かれてしまう)。

### 4.4 パターンのファイルの形 (Developer への指示)

```tsx
// パターン 2: ターミナル / ブラウン管。
import mono400 from "./fonts/mplus1code/MPLUS1Code-400.ttf";
import mono700 from "./fonts/mplus1code/MPLUS1Code-700.ttf";
import { Icon, LANDSCAPE, SubtitleText, chapterLabel, useEnter, type HookContent } from "../common.js";
import type { MockPattern } from "../pattern.js";

function TerminalScene({ content }: { content: HookContent }) {
  // 背景から字幕・進み具合まで、全部をここで描く
}

export const pattern: MockPattern = {
  id: "02-terminal",
  name: "ターミナル / ブラウン管",
  fonts: [
    { family: "M PLUS 1 Code", url: mono400, weight: "400" },
    { family: "M PLUS 1 Code", url: mono700, weight: "700" },
  ],
  Scene: TerminalScene,
};
```

- 変えてよいのは、自分のパターンの `patterns/<id>.tsx` (大きければ `patterns/<id>/` に分ける)、`patterns/fonts/<名前>/`、`docs/design/style-patterns/<id>.png`、このメモの自分のパターンの節 (§5) の「描いた結果」の行だけ。
- `content.ts`・`common.tsx`・`pattern*.ts*`・`render.ts`・`icons.tsx`・ほかのパターンは変えない。共通の部品に足したいものがあれば、変える前に相談する。
- 文字はすべて `content` から読む。字幕は `SubtitleText` に `emStyle` (強調の語の見た目) を渡して描く。
- ダーク系 (2〜5) は、`../tokens.ts` の `alpha`・`textGlow`・`boxGlow` と、`../parts.tsx` の部品を使い回してよい。色は自分のファイルで定義する (`NEON_THEMES` に足さない)。
- 乱れ (グリッチ、手書きの揺れ、ノイズ) は Remotion の `random(seed)` で決め、`Math.random()` を使わない (同じフレームは何度描いても同じにする)。
- CSS の `transition`・`animation` を使わない。動きは `useCurrentFrame()` から計算する。
- 描いたら、§5 の自分の節の「描いた結果」に、気づいたこと (読みやすさ、仕様から変えたこと) を 1〜3 行で書く。

## 5. パターンごとの仕様

色は `#rrggbb`。「強調」は題の 2 行目と字幕の強調の語の色。

### 5.1 パターン 1: ネオン HUD (基準) — `01-neon-hud`

- 仕様: [見た目の方針](visual-style.md) §3〜§11 のとおり (cyan のテーマ)。
- 色: 地 `#05060f`、中央の明かり `#0d1640`、主 `#00e5ff`、副 `#ff3df2`、強調の語 `#ffd23d`、文字 `#eef7ff`、弱い文字 `#8fa3c8`。
- 重さ: 中 (計測で 約 1.9 倍)。
- 描いた結果: [01-neon-hud.png](style-patterns/01-neon-hud.png)。見た目の方針のモックと同じ絵 (ファイルも一致)。

### 5.2 パターン 2: ターミナル / ブラウン管 — `02-terminal`

古い端末の画面。緑の蛍光体の文字、走査線、画面の丸み。

- 色: 地 (ベゼルの外) `#050705`、画面 `#031a0a`、主 (蛍光体の緑) `#33ff66`、暗い緑 `#1f9e45`、強調 (琥珀) `#ffb000`、文字 `#c8ffd6`、弱い文字 `#4f8a5f`。
- 文字: すべて **M PLUS 1 Code** (等幅、和文あり、OFL)。題は 700、字幕は 700。英字の飾りも同じフォント。
- 背景と質感: 画面の外は暗いベゼル (角の丸い枠、`border-radius` 48px)。画面の中は、走査線 (3px ごとに 1px の暗い線)、端を暗くする内側の影 (`inset` の `box-shadow`) で丸みを出す。ノイズは無し。
- 配置の案: 上の帯をプロンプトの行にする (`kumo@demo:~$ kumo check ./config.yaml` の後ろに章の見出し)。題は 2 行、2 行目の後ろに四角のカーソル (`█`) を置く。アイコンは題の左、緑の線で描き、まわりを `+--+` の罫線 (等幅の文字か、1px の線) で囲む。
- 光や影: 題に 2 層の `text-shadow` (緑、4px と 16px)。ほかの文字は 1 層 (2px) まで。
- 字幕: 画面の下に `>` を頭に付けた 2 行。板は画面の色より暗い面 (`#010a04`、不透明)。強調の語は琥珀の色と下線。
- 進み具合: `[###.......] 01/06` のような文字の棒。
- 動き: 題は 1 文字ずつ打たれる (2 フレームに 1 字)。カーソルは 15 フレームごとに点滅。場面の切り替えは、画面が横の 1 本の線に縮んで消え、線から開く (ブラウン管の電源)。
- 重さ: 軽い〜中 (文字の影が 2 層まで、走査線は 1 枚の背景の柄)。
- 描いた結果: [02-terminal.png](style-patterns/02-terminal.png)。緑の文字は読みやすい。アイコンの枠は、文字の `+--+` ではなく、点線の枠と角の `+` にした (等幅の幅に依存しないため)。字幕の板は画面より暗く、強調は琥珀と下線。

### 5.3 パターン 3: シンセウェーブ — `03-synthwave`

1980 年代風の夕焼け、縞の太陽、マゼンタのグリッド、金属の文字。

- 色: 地 `#120024`、空の上 `#2b0a4a`、空の地平 `#ff2e88`、太陽 `#ffd23d` → `#ff3d7f` (上から下)、グリッド `#ff2ec4`、副 (アイコン) `#00f0ff`、強調の語 `#ffd23d`、文字 `#fff2fb`、弱い文字 `#c9a3e6`。
- 文字: 題は Noto Sans JP 900 を `skewX(-8deg)` で斜めにする。英字のラベル (`TODAY'S TOOL — KUMO`) は **Orbitron** (OFL) 700。
- 背景と質感: 空のグラデーション、地平に縞の太陽 (円のグラデーションに、横の縞の `mask-image` で隙間を開ける)、遠景の山 (SVG の多角形、線だけ)、床の遠近のグリッド (パターン 1 の `NeonBackground` の床と同じ作り)。
- 光や影: 題の 2 行目は金属 (クローム) の文字: `background-clip: text` に、白 → 水色 → 濃い紫 (地平の線) → 桃色 の縦のグラデーション、外に 2 層のマゼンタのグロー。地平の線に光。
- アイコン: 太陽の前ではなく、題の左に水色のネオンの線 (パターン 1 の輪と同じ作り) で置く。
- 字幕: 濃い紫の半透明の板 (`rgba(18, 0, 36, 0.82)`) と白の文字。強調の語は黄。
- 動き: グリッドが手前に流れ、太陽の縞がゆっくり下へ動く。題の金属の文字に、光の帯が横切る (2 秒に 1 回)。
- 重さ: 中 (グロー、遠近のグリッド、`mask-image`)。背景 (空・太陽・山) は動きが小さいので、事前に画像にできる。
- 描いた結果: [03-synthwave.png](style-patterns/03-synthwave.png)。金属の文字は、空の桃色に埋もれたので、暗い紫の縁取り (`-webkit-text-stroke`) を足した。太陽は、題に重ならないよう右に置いた。静止画は、光の帯が題の途中にある。

### 5.4 パターン 4: グリッチ・サイバーパンク — `04-glitch`

黄と黒の警告色、角を切った板、色ずれと横の裂け目。

- 色: 地 `#0b0b0f`、主 (黄) `#fcee0a`、副 (水色) `#00f0ff`、差し色 (赤) `#ff003c`、文字 `#f2f2f2`、弱い文字 `#7a7a8c`。
- 文字: 題は Noto Sans JP 900。英字のラベル・番号は **Chakra Petch** (OFL) 600〜700。
- 背景と質感: 黒の地に、細い斜めの警告の縞 (黄と黒、`repeating-linear-gradient`) を画面の端に帯で置く。バーコード風の縦線、小さな英数字の飾り (`SYS//KUMO.CHK`)。
- 板: 角を切った形 (`clip-path: polygon(...)`)。上の帯の章の番号は、黄の地に黒の文字の切り欠きの板。
- 光や影: グローは使わない (平らで硬い)。題の 2 行目に色ずれ: 同じ文字を赤と水色で 2 枚重ね、左右に 4〜6px ずらす。さらに横の裂け目を 2〜3 本 (`clip-path: inset()` で切った帯を 10〜30px 横にずらす)。
- アイコン: 黄の切り欠きの板の上に、黒の線のアイコン。
- 字幕: 黒の板と、左に黄の太い線。文字は白。強調の語は黄の地に黒の文字 (板の中の小さな板)。
- 動き: 色ずれと裂け目は、語が入る 4〜6 フレームと、場面の切り替えにだけ出す (ずっと出すと読めない)。裂け目の位置は `random(seed)` で決める。
- 重さ: 軽い〜中 (ぼかしは無いが、題の文字を 3 枚重ねる。出すのは短い間だけ)。
- 描いた結果: [04-glitch.png](style-patterns/04-glitch.png)。色ずれと裂け目は、強調が決まる 41〜47 フレームだけ出す。静止画は 45 フレーム目に当たるので、色ずれが写る。裂け目は 2 本までにした (3 本では読めなかった)。

### 5.5 パターン 5: ダークなホログラム / 設計図 — `05-blueprint`

紺の方眼紙に、細い線の設計図と、浮かぶ半透明のホログラム。

- 色: 地 `#06142b`、方眼の細線 `#2f6fb3` (25%)、太線 (100px ごと) `#2f6fb3` (45%)、主 (ホログラム) `#7fdbff`、副 `#a0ffe6`、強調 (注記の橙) `#ffb36b`、文字 `#e6f4ff`、弱い文字 `#7fa3c8`。
- 文字: 題は Noto Sans JP 700 (細めで、設計図らしく)。番号・寸法・注記は **Share Tech Mono** (OFL)。
- 背景と質感: 20px の方眼と 100px の太線。画面の四隅に図面の枠 (外枠の線と、右下の表題欄 `FIG.01 KUMO / SCALE 1:1`)。
- 配置の案: アイコンを大きな線画にする。盾を 1px〜1.5px の線で描き、作図の補助線 (外接する円、中心の十字、点線の写し) と、寸法の線 (両端に矢印、`240` などの数字) を添える。題の横に、引き出し線で注記 (`01 — 設定を検査`)。
- 光や影: ホログラムの部分 (アイコン) だけ、`#7fdbff` の半透明の塗り (10%) と、1 層の淡いグロー。上から下へ通る走査の光の帯 (1 本)。
- 字幕: 図面の注記の箱 (細い枠と角の目盛り)。地は `#06142b` の不透明。強調の語は橙と下線。
- 動き: 線が描かれていく (`stroke-dashoffset`)、寸法の数字が数え上がる、走査の帯が通る。
- 重さ: 軽い〜中 (SVG の線。グローは 1 か所)。
- 描いた結果: [05-blueprint.png](style-patterns/05-blueprint.png)。細い線と注記で読みやすい。仕様から変えたところ: 進み具合を、右下の表題欄と重ならないよう左 1520px までの細い 6 区切りにした。盾の中の線は、アイコンを大きくしたので 1.5px 相当の細さ。

### 5.6 パターン 6: キーノート風ミニマル — `06-keynote`

黒の地に、大きな文字と 1 つの強調色。飾りを削る。

- 色: 地 `#000000`、主 (強調) `#2997ff`、強調のグラデーション `#2997ff` → `#a259ff`、文字 `#f5f5f7`、弱い文字 `#86868b`。
- 文字: 題は Noto Sans JP 800〜900、160〜180px。英字のラベルと番号は **Inter** (OFL、可変) 600。特定の会社のフォント (SF Pro など) は使わない。
- 背景と質感: 無地。中央にごく淡い明かり (`radial-gradient`、`#0e1a2b` から黒) を 1 つだけ。
- 配置の案: 題を中央寄せ。アイコンは題の上に小さく (96px)、グラデーションの塗り。上の帯は小さく弱い色 (`01/06  今日の題材` と右にタグ)。パネル・枠は使わない。
- 光や影: 無し。題の 2 行目に、左から右の青 → 紫のグラデーション (`background-clip: text`)。
- 字幕: 板なし、白の文字に弱い影 (`0 2px 8px rgba(0,0,0,0.6)`)。強調の語は `#2997ff`。
- 動き: ゆっくりした出方 (下から 20px と、不透明度、12〜18 フレーム)。1 度に 1 つずつ。場面の切り替えは短いフェード。
- 重さ: 軽い (最も軽い)。
- 描いた結果: [06-keynote.png](style-patterns/06-keynote.png)。最も少ない要素で、題が最も大きく読める。アイコンのグラデーションは、縦線が欠けないよう `userSpaceOnUse` で指定した。

### 5.7 パターン 8: 黒板・手書きのノート — `08-chalkboard`

緑の黒板に、チョークの手書き。授業のような親しみ。

- 色: 板 `#1f3b2d` (明るいむら `#2a4a39`)、木の枠 `#6b4a2b`、チョークの白 `#f4f1e8`、黄 `#ffe066`、桃 `#ff9fb2`、水色 `#8fd3ff`、弱い文字 `#a9bfae`。
- 文字: 題と飾りは **Yusei Magic** (OFL、マーカーの手書き)。字幕は **Klee One** (OFL) 600 (読みやすさを優先)。
- 背景と質感: 板のむら (大きな `radial-gradient` を 3〜4 枚重ねる) と、消した跡のかすれ (淡い白の斜めの帯)。チョークの粉の粒は SVG の `feTurbulence` で 1 回描き、画像として敷く。画面の外周に木の枠 (24px)。
- 配置の案: 左上に日付風の `01/06` を丸で囲む。題は板書のように左寄せ、2 行目に黄の波線の下線。アイコンはチョークの線 (白、線の太さ 2.5) と、手描きの矢印で題を指す。
- 光や影: 無し。チョークのかすれは、文字に淡い白の `text-shadow` (ぼかし 1〜2px) で出す。字幕には掛けない。
- 字幕: 板の下の部分に、白の文字。板の上に、少し暗い帯 (`rgba(0,0,0,0.25)`) を敷く。強調の語は黄と、手描きの丸の囲み。
- 動き: 字が書かれていく (左から右へ `clip-path` で見せる)、下線と矢印が引かれる (`stroke-dashoffset`)。場面の切り替えは、黒板消しで拭くように横へ消す。
- 重さ: 中〜重い (SVG のフィルタ)。粉の粒と板のむらは事前に画像にすれば軽い。文字の揺れを毎フレーム SVG のフィルタで出すのは採らない。
- 描いた結果: [08-chalkboard.png](style-patterns/08-chalkboard.png)。仕様から変えたところ: (1) アイコンの線は 2.5 だと 300px で太すぎるので 1.7、(2) Klee One は 600 までしか無く細いので、字幕に 1.2px の同色の縁を足して太さを補った、(3) 粉の粒は 256 色化で重くなるので、粒を疎にして薄くした。それでも 700 KB 前後で、目安の 500 KB を超える (板のなめらかな地が原因。実際の動画では出ない)。

### 5.8 パターン 9: 8bit レトロゲーム — `09-pixel`

少ない色、ドットの文字、ゲームの会話の窓。

- 色 (8 色に限る): 黒 `#000000`、白 `#fcfcfc`、灰 `#7c7c7c`、空 `#3cbcfc`、紺 `#0058f8`、金 `#f8b800`、赤 `#e40058`、緑 `#00a800`。強調は金。
- 文字: 和文は **DotGothic16** (OFL、ドットのゴシック)。英数字 (`STAGE 01/06`、`KUMO`) は **Press Start 2P** (OFL)。どちらも 16px の整数倍の大きさにする (題 96px・128px、字幕 48px)。
- 背景と質感: 紺の夜空に、2×2〜4×4 の点の星。下に 8px の升の地面 (ブロックの段、自分で描く)。ぼかし・グラデーションは使わない。
- 配置の案: 上の帯は `STAGE 01/06` と、ハートや残機のような 6 つの升 (今の章を金で塗る)。題は白の文字に、右下へ 8px ずらした黒の影 (ぼかしなし)。アイコンは盾を 16×16 のドット絵で新しく描き、8 倍で置く (`image-rendering: pixelated`、または升ごとの `rect`)。
- 光や影: 無し (ずらした影だけ)。
- 字幕: RPG の会話の窓: 黒の地、白の 2 重の枠 (外 6px、内 2px)、右下に `▼`。強調の語は金。
- 動き: 動きは 4 フレームごと (8fps) に段で変える。字は 1 字ずつ出る。`▼` は点滅。場面の切り替えは、升の大きなモザイク。
- 重さ: 軽い (平らな色だけ)。
- 描いた結果: [09-pixel.png](style-patterns/09-pixel.png)。盾は 16×16 を 16 倍 (256px) で置いた (8 倍では場面の中心として小さい)。DotGothic16 は太さが 400 だけなので、字幕と題は擬似の太字 (`font-weight: 700`) で読みやすくした。強調の語に金と下線。

### 5.9 パターン 10: ポップ / メンフィス — `10-pop`

明るい地に、原色の幾何学の形、太い黒の線、ずらした影。

- 色: 地 `#fff4e0`、黒 (線・文字) `#111111`、珊瑚 `#ff5a5f`、黄 `#ffd23f`、青緑 `#3ec1d3`、紫 `#6c4bd8`、白 `#ffffff`。強調は珊瑚、字幕の強調の語は黄のマーカー。
- 文字: 題は **Dela Gothic One** (OFL、太い和文)。字幕は Noto Sans JP 800。
- 背景と質感: 地に、三角・円・波線・ジグザグ・点の柄を散らす (CSS と SVG、10〜14 個、パネルの領域の外寄り)。点の柄は `radial-gradient` の繰り返し。
- 配置の案: 題を白のカードに載せ、カードを -3° 傾ける。カードは黒の 6px の線と、右下へ 12px ずらした黒の影。アイコンはステッカー (黄の円に黒の線、白の縁取り)、-8° 傾ける。章の番号とタグは、黒の線の丸い札。
- 光や影: ずらした影だけ (ぼかしなし)。
- 字幕: 白の板、黒の 4px の線、ずらした影。文字は黒。強調の語の下に黄のマーカー (語の下半分を塗る)。
- 動き: 弾む spring (行き過ぎてから戻る、damping 8〜10)。形はゆっくり回る・揺れる。ステッカーは 0 → 1.1 → 1 で貼られる。
- 重さ: 軽い。
- 描いた結果: [10-pop.png](style-patterns/10-pop.png)。字幕・題とも読みやすい。形が字幕の板や上の帯の札に重ならないよう置き直した。題の強調は、文字の縁取りだと潰れるため、ずらした黒の影にした。

### 5.10 パターン 12: グラスモーフィズム — `12-glass`

色の玉がにじむ暗い地に、すりガラスの板。

- 色: 地 `#0b0e1f`、玉 `#7b5cff`・`#00d4ff`・`#ff6ad5`、ガラスの面 `rgba(255,255,255,0.08)`、ガラスの縁 `rgba(255,255,255,0.28)`、文字 `#ffffff`、弱い文字 `#b7bdd8`、強調 `#00d4ff` → `#ff6ad5` のグラデーション。
- 文字: 題は Noto Sans JP 800。英字のラベルは **Inter** (OFL、可変) 500。
- 背景と質感: 大きな色の玉 3〜4 個 (`radial-gradient` の円。`filter: blur()` を使わず、グラデーションの端を透明にしてぼかしに見せる)。
- 板: 題とアイコンを 1 枚のガラスの板に載せる。`backdrop-filter: blur(24px) saturate(140%)`、1px の縁、上の縁に白の光の線、角の丸み 32px。アイコンは丸いガラスの中、白の線。
- 光や影: 板の下に淡い影 (`0 20px 60px rgba(0,0,0,0.35)`)。グローは無し。
- 字幕: 横長のガラスの帯 (板と同じ作り)。下の玉の色で読みにくくならないよう、面を濃くする (`rgba(11,14,31,0.55)`)。強調の語はグラデーションの文字。
- 動き: 玉がゆっくり漂う (ガラスの向こうの色が変わる)。板の上を光の筋が斜めに横切る。
- 重さ: **重い**。`backdrop-filter` のぼかしは、GPU の無い描画で遅い。動画にするなら、(1) 背景を事前に画像にし、ぼかした版も事前に作って板の形で切り抜く、(2) ガラスを `backdrop-filter` 無しの半透明の面にする、のどちらか。静止画は `backdrop-filter` で描いて見た目を比べる。
- 描いた結果: [12-glass.png](style-patterns/12-glass.png)。`backdrop-filter` で描いた。題の強調 (水色→桃) が桃の玉の上で読みにくかったため、玉を板の外寄りに動かし、板の面を少し暗くした。

### 5.11 パターン 14: インフォグラフィック — `14-infographic`

明るい紙に、図記号 (ピクトグラム)・矢印・番号で、流れを図にする。

- 色: 地 `#f6f7fb`、文字 `#1b2a4a`、弱い文字 `#8a94a6`、青 `#2f6fed`、橙 `#ff7a45`、緑 `#19b37d`、黄 `#f5b700`、面 `#ffffff`、線 `#d9deea`。強調は橙。
- 文字: 題は Noto Sans JP 900。字幕・ラベル・番号は **BIZ UDPGothic** (OFL、読みやすさを目的に作られた書体) 700。
- 背景と質感: 無地に、ごく淡い 40px の点の方眼。
- 配置の案: 左に題 (2 行目の橙)。右に、小さな流れ図「設定ファイル → Kumo (盾) → 実行」を、丸い図記号 3 つと矢印で描く (Kumo の丸が主のアイコン、ほかの 2 つは Lucide の `file-code`・`play` を写す)。間違いの印 (赤の小さな `!`) を、ファイルと Kumo の間に置く。上の帯の章の番号は、6 つの番号の丸の段 (今の章を青で塗る)。
- 光や影: 白の面に、淡い影 (`0 4px 16px rgba(27,42,74,0.08)`)。
- 字幕: 白の板、左に橙の太い線。文字は紺。強調の語は橙の太字と下線。
- 動き: 図記号が順に出る (6 フレームずつずらす)、矢印がのびる、間違いの印が揺れる (1 回)。章の丸の段が左から埋まる。
- 重さ: 軽い。
- 描いた結果: [14-infographic.png](style-patterns/14-infographic.png)。白の板の上の橙は、コントラスト比が足りないため、字幕の強調の語だけ濃い橙 (`#c2410c`) にし、下線は橙のまま。図記号の下に、場面の意味を変えない短いラベル (設定ファイル / Kumo / 実行) を足した。

## 6. 追加のフォントと素材

すべて Google Fonts のリポジトリにあり、ライセンスは SIL OFL 1.1 (2026-12-02、CSS API と `ofl/<名前>/OFL.txt` が取れることを確かめた)。入手は §4.3 のコマンド。

| パターン | フォント (`--family`) | 太さ | `ofl/` の名前 |
| --- | --- | --- | --- |
| 2 | M PLUS 1 Code | 400, 700 | `mplus1code` |
| 3 | Orbitron | 700 | `orbitron` |
| 4 | Chakra Petch | 600, 700 | `chakrapetch` |
| 5 | Share Tech Mono | 400 | `sharetechmono` |
| 6, 12 | Inter | 6 は 600、12 は 500 | `inter` |
| 8 | Yusei Magic | 400 | `yuseimagic` |
| 8 | Klee One | 600 | `kleeone` |
| 9 | DotGothic16 | 400 | `dotgothic16` |
| 9 | Press Start 2P | 400 | `pressstart2p` |
| 10 | Dela Gothic One | 400 | `delagothicone` |
| 14 | BIZ UDPGothic | 700 | `bizudpgothic` |

- 画像・音の素材は要らない。背景の柄・山・ドット絵・黒板のむらは、CSS と SVG で描く。
- 足すアイコンの形 (Lucide): 14 の `file-code`・`play`。パターンのファイルの中に写す (§3.4)。

## 7. 描く人の分け方 (案)

重さ (§3.5) と、描く量 (自分で描く絵の多さ) が偏らないように分ける。似た部品を同じ人にまとめる。

| 人 | パターン | 重さ | まとめた理由 |
| --- | --- | --- | --- |
| A | 2 ターミナル、3 シンセウェーブ、4 グリッチ、9 8bit | 軽・中・中・軽 | レトロとサイバー。走査線・等幅とドットの文字・ネオンの部品 (`parts.tsx`) を使い回せる。2 と 9 は軽い |
| B | 5 設計図、6 キーノート、8 黒板 | 中・軽・重 | 線を描いていく部品 (`stroke-dashoffset`、手描きの線) が共通。6 は軽い |
| C | 10 ポップ、12 グラス、14 インフォグラフィック | 軽・重・軽 | 明るい・平らな面と板の系統。12 だけ重い |

## 8. 参考にした作例と資料

要素として取り入れたもの。特定の作品の見た目を写すためのものではない。

ターミナル / ブラウン管:

- CSS-Tricks「Old Timey Terminal Styling」(走査線の重ね方) https://css-tricks.com/old-timey-terminal-styling/
- DEV Community「Retro CRT terminal screen in CSS + JS」 https://dev.to/ekeijl/retro-crt-terminal-screen-in-css-js-4afh

シンセウェーブ:

- daisyUI trends「Synthwave / Outrun」(地平・マゼンタと水色・グリッド・金属の文字) https://trends.daisyui.com/trend/synthwave-outrun/
- Medium「Outrun: The Aesthetic Deconstructed」 https://medium.com/@cywjoel/outrun-the-aesthetic-deconstructed-dbd3cd8679b7

グリッチ:

- Codrops「CSS Glitch Effect」(重ねた層の `clip-path`) https://tympanus.net/codrops/2017/12/21/css-glitch-effect/
- web.dev GUI Challenges「Thinking on ways to solve GLITCH effects」 https://web.dev/shows/gui-challenges/MR7dClW6iBg

ホログラム / 設計図 (FUI):

- gskinner「FUI FUN: Learning to Make HUDs」(細い線、単純な幾何、強いコントラスト) https://blog.gskinner.com/?p=3905
- daisyUI trends「FUI / HUD」(走査、計器、短いデータの動き) https://trends.daisyui.com/trend/fui-hud/

キーノート風ミニマル:

- Apple「Keynote」(製品の紹介。大きな文字と少ない色の作例として見た) https://www.apple.com/keynote/

黒板・手書き:

- Fontsource「Klee One」(ライセンスと字の形) https://fontsource.org/fonts/klee-one/about

8bit:

- Google Fonts「DotGothic16」 https://fonts.google.com/specimen/DotGothic16
- daisyUI trends「Pixel Art」(限った色、ずらした影、ぼかしを使わない) https://trends.daisyui.com/trend/pixel-art/

ポップ / メンフィス:

- Creative Bloq「10 iconic examples of Memphis design」 https://www.creativebloq.com/inspiration/10-iconic-examples-of-memphis-design
- Envato「The rise and fall (and return) of Memphis patterns」 https://elements.envato.com/learn/memphis-patterns

グラスモーフィズム:

- LogRocket「How to implement glassmorphism with CSS」 https://blog.logrocket.com/implement-glassmorphism-css/
- MDN「backdrop-filter」 https://developer.mozilla.org/docs/Web/CSS/backdrop-filter

インフォグラフィック:

- Nielsen Norman Group「Designing Effective Infographics」 https://www.nngroup.com/articles/designing-effective-infographics/
- Designer Daily「Motion graphics that actually communicate」 https://www.designer-daily.com/motion-graphics-that-actually-communicate-lessons-from-explainer-videos-213110

描画の重さ:

- Remotion「GPU」(GPU が無いと遅くなる CSS) https://www.remotion.dev/docs/gpu
- Remotion「Performance」 https://www.remotion.dev/docs/performance
- Google Fonts「CSS API の `text` の指定」 https://developers.google.com/fonts/docs/getting_started#optimizing_your_font_requests

フォントのライセンス:

- SIL Open Font License https://openfontlicense.org/
- Google Fonts のリポジトリ (`ofl/`) https://github.com/google/fonts
