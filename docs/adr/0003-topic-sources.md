# ADR 0003: 題材の取得方法

- 状態: 提案 (設計メモの承認で採用)
- 日付: 2026-11-30
- 関係: [設計メモ](../design/videoforge.md) §5、[ADR 0005](0005-state-storage.md)、調査メモ「2026-11-30 自動動画の技術の構成」

## Context

GitHub のトレンドや技術ニュースから、毎日 1 つの題材を選ぶ。後から記事・製品・ニュースなど、別の題材にも差し替えられる作りにする。GitHub の Trending には公式の API がなく、HTML のスクレイピングで得た情報を使ってよいのは、GitHub の規約 (Acceptable Use Policies) では研究とアーカイブの目的だけと読める。

## Decision

- 題材の取得は `Source` のインターフェース (`fetchCandidates` / `fetchDetail`) の実装にする。後ろの段階 (選定 → 台本 → 音声 → 描画 → 投稿) は共通にする。
- 最初の版のソースは 3 つ:
  1. **GitHub Search API** (`/search/repositories`) と、自分で記録した**星の数の前日差**で、Trending を近似する。
  2. **RSS**: Zenn、Qiita (人気)、はてなブックマーク (テクノロジー)、GitHub Blog・Changelog。
  3. **Hacker News の公式 API** (top stories)。
- `github.com/trending` などの HTML は取らない。第三者がスクレイピングした trending の API も使わない。
- 記事の本文は、RSS の要約と、公式の API で取れるもの (Qiita API v2、GitHub の README) だけを使う。記事のページの HTML は取らない。

## Alternatives

- **github.com/trending のスクレイピング**: 規約に合わない。採らない。
- **第三者の trending の API** (OSS Insight など): 元がスクレイピングか、取り込みが止まっている (2026-03-01 から使えないと返す)。採らない。
- **GH Archive (公開のイベントの記録)**: 星のイベントから伸びを正確に出せる可能性がある。取り込みの量と、2026 年のイベントの欠け (OSS Insight の応答) が未確認。将来の候補。
- **記事のページの HTML を取る**: 本文が増えて台本の質は上がるが、サイトごとの規約の確認が要る。最初の版はしない。

## Consequences

- Search API の上限 (認証ありで 1 分 30 回、1 回 100 件、合計 1,000 件) の中で、1 日数回の検索で足りる。
- 星の前日差には、前日のスナップショットが要る ([ADR 0005](0005-state-storage.md))。初日は差が取れず、「星 ÷ 日数」で近似する。

### Risks

- Search の検索の条件から外れた「古くて急に伸びたリポジトリ」は拾いにくい。HN・はてなの記事が指すリポジトリを寄せることで補う。
- RSS の項目の形は予告なく変わる。壊れた項目は飛ばし、ソースが続けて空なら通知する。

### Negative

- 本物の Trending と順位が違う。
- RSS の要約だけでは、記事の題材の台本が薄くなる。薄いものは選定で外す。
