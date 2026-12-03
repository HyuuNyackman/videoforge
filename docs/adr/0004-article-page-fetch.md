# ADR 0004: 記事のページ (HTML) を取る条件

- 状態: Accepted
- 日付: 2026-12-03
- 関係: [設計メモ](../design/videoforge.md) §5.1

## Context

記事の本文は、これまで RSS の要約と、公式の API・フィード (Qiita API v2、GitHub Blog の全文) だけから取っていた。Zenn の記事や、はてなブックマーク・Hacker News のリンク先は、要約しか材料がなく、台本が薄くなる。記事のページの HTML を取れば本文が使えるが、サイトの方針は一様ではない。

分かっている事実:

- robots.txt は RFC 9309 に決まりがある。User-agent の一致は大文字小文字を区別せず、合うグループがなければ `*` を使う。4xx は制限なし、5xx は全部禁止とみなす。
- AI の利用の意思表示には、`Content-Usage` (IETF aipref の草案。robots.txt の行か HTTP ヘッダー。`ai-use=n` で不可)、`Content-Signal` (Cloudflare の Content Signals Policy。robots.txt の行。`ai-input=no` で不可)、`noai` (`X-Robots-Tag`・meta robots)、TDMRep の `tdm-reservation: 1` (ヘッダー・meta) がある。
- Zenn の記事のページは robots.txt で許可されている。
- 大手の報道のサイトは、規約で AI への利用を禁じる例が多い。
- Qiita は公式ヘルプがスクレイピングを禁じているので API だけを使う。

## Decision

選んだ 1 件の記事のページを、次の条件をすべて満たすときだけ取る。

1. 対象は、Zenn の記事のページと、はてなブックマーク・Hacker News のリンク先。はてな・HN のページそのもの、Qiita・GitHub のページ、サイトの内部の API (`/api/...`) は取らない。
2. robots.txt (RFC 9309) が記事の URL を禁じていない。4xx は制限なし、5xx・届かないときは取らない。`Crawl-delay` は守り、設定の上限を超えるサイトは取らない。
3. `ChatGPT-User`・`Claude-User`・`Perplexity-User`・`GPTBot`・`ClaudeBot`・`Google-Extended`・`CCBot` のどのグループも、記事の URL を禁じていない。
4. `Content-Usage` の `ai-use=n` (robots.txt・ヘッダー)、`Content-Signal` の `ai-input=no`、`noai`、`tdm-reservation: 1` がない。
5. ドメインが、報道のサイトの除外の一覧に入っていない。
6. 取るのは 1 件だけ。robots.txt 1 回とページ 1 回 (失敗は 1 回だけやり直す。同じホスト内の転送は 2 回まで追い、転送先にも 2〜4 を当てる。別のホストへの転送は追わない)。User-Agent は他の取得と同じ名乗りで、ブラウザのふりをしない。待ちの上限は設定 (`articleBody.timeoutMs`)。

決まりの一覧 (AI のクローラの名前、意思表示の項目、除外のドメイン、`Crawl-delay` の上限、取らないホスト) は `config/article-page.json` に置く。2026-12-03 に確かめた。

本文の抜き出しは `@mozilla/readability` 0.6.0 (Apache-2.0) と `linkedom` 0.18.15 (ISC)。抜き出した HTML から、既存の処理で本文の文字だけにする。

本文の扱いは、これまでの本文と同じ。`topic.json`・archive・ログ・成果物に書かず、写しの検査を当て、上限で切り、取れなければ要約で続ける。取らなかったときは、ログに決まりの名前だけを出す。手元のメモから選んだ題材も含め、URL・ホスト名はログに出さない。

## Alternatives

- **取らない (API・フィードだけ)**: 決まりを気にしなくてよいが、Zenn・リンク先の記事は要約だけになり、台本が薄い。
- **決まりなしで取る**: サイトの意思表示を無視するので採らない。
- **HTML を自前の処理だけで抜き出す**: 広告・ナビゲーションの除去が弱く、Readability を使うほうが安定する。

## Consequences

- 決まりを満たすサイトだけ本文が使える。多くのサイトが AI 向けの意思表示を足すと、取れる記事は減る。
- `Content-Usage` は草案で、書式や項目の名前が変わりうる。草案が変わったら一覧を見直す。
- robots.txt が届かないときは取らないので、サイトの一時的な障害でも、その日は要約で台本を作る。
- 依存が 2 つ増える (`@mozilla/readability`、`linkedom`)。
