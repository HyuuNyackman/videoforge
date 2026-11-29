# ADR 0001: 言語と描画の方式

- 状態: 提案 (設計メモの承認で採用)
- 日付: 2026-11-30
- 関係: [設計メモ](../design/videoforge.md) §3・§10、調査メモ「2026-11-30 自動動画の技術の構成」

## Context

台本 → 音声 → 動画の描画 → 投稿を 1 つのパイプラインで動かす。横 (16:9、3〜5 分) と縦の Shorts (9:16、60 秒以下) を同じ台本から作り、音声の実際の長さで画面のタイミングを決める。画像の生成は Gemini の無料枠にないので、画面はテンプレートの描画で作る。実行は GitHub Actions の非公開のランナー (2 vCPU・8 GB、月 約 2,000 分) で、費用は 0 円を目指す。

## Decision

- 言語は **TypeScript (Node.js)** にまとめる。
- 描画は **Remotion** を使う。横と Shorts は、同じ props から幅と高さの違う 2 つの Composition で作り、長さは `calculateMetadata` で音声から決める。サムネイルは `renderStill` で作る。
- 描画は `Renderer` のインターフェースの後ろに置き、PoC (設計メモ §10) で遅いと分かれば、**「Remotion の静止画 + FFmpeg 直」** の実装に替える。替える判断は、横 4 分の描画の中央値が 30 分を超える、または毎日の全体が 45 分を超えるとき。

## Alternatives

- **A. TypeScript + Remotion** (採る): React と CSS で画面のテンプレートを作れる。横と縦、字幕、音声の長さに合わせた尺が公式の機能で揃う。会社でない個人は、収益化しても自動化しても Free License で無料。Gemini の SDK、Zod、YouTube のクライアントも TS にある。
- **B. Python + FFmpeg 直** (調査の次の案): 描画は軽く速い見込み。動きの表現は落ちる。言語が 2 つに分かれる (Remotion を使わないなら 1 つ) が、`AGENTS.md` の前提の TS からは外れる。
- **B'. TypeScript + Remotion の静止画 + FFmpeg 直** (予備): 言語は TS のまま、Chromium で描くのは節ごとの静止画だけにして、組み立ては FFmpeg。B の速さと A のテンプレートの両方を取る。A が遅いときの逃げ道にする。
- **C. MoviePy / Revideo / Motion Canvas**: MoviePy は Python でフレームを作るので速くならない見込み。Revideo と Motion Canvas は Chromium が要り、A と同じ弱みで、情報が少ない。

## Consequences

- 部品の差し替え: `RenderProps` を A と B' で共通にするので、テンプレートの作り直しは静止画の分だけで済む。
- Chrome Headless Shell と Linux の依存ライブラリがランナーに要る。キャッシュする。

### Risks

- 2 vCPU の CPU だけでの描画の時間が未実測 (推測で 4 分 1080p に 10〜30 分)。超えると月の分数を圧迫する。PoC で測る。
- Remotion 5.0 でライセンスの変更が告知されている。Free License の条件 (個人・3 人まで) を、版を上げるたびに確かめる。
- 将来、4 人以上の会社で運営するなら Company License が要る。

### Negative

- GPU を使う CSS (影・グラデーション・ぼかし) は CPU で遅いので、見た目の表現が制約される (画像にしておく)。
- B' に替えると、動き (出入りのアニメーション) はほぼなくなる。

## 追記 (PoC の結果)

(計測の Issue で、結果と結論をここに書く)
