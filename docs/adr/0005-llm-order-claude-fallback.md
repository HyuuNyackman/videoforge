# ADR 0005: 台本の LLM の構成。Gemini の無料枠を先に、混雑のときだけ有料の Claude Haiku に落とす

- 状態: Accepted
- 日付: 2026-12-03
- 関係: [設計メモ](../design/videoforge.md) §3 (台本の LLM)

## Context

題材の選定と台本は、Gemini の無料枠で動かしている。無料枠は 1 日にモデルごと 20 回で、Gemini は混雑のときに 503 や 429 を返す。これまでは、同じモデルでの待ちとやり直し、モデルの周回で乗り切っていた。待ちが多く、実行の時間が長くなり、失敗した呼び出しも無料枠を使う。

分かっている事実 (公式のドキュメントで 2026-12-03 に確かめた):

- Claude Haiku 5.5 の API 名は `claude-haiku-5-5` (日付の接尾辞はない)。単価は入力 $0.10・出力 $0.50 / 100 万トークン。入力が 100K トークンを超える呼び出しは $0.50・$2.50。
- Haiku 5.5 の thinking は adaptive が既定で、深さは `output_config.effort` (既定 `medium`) で決める。`thinking.budget_tokens` (手動の予算)、`temperature` などのサンプリングの値、アシスタントの prefill は、エラーになる。
- 構造化出力は `output_config.format` (`json_schema`) に渡す。オブジェクトには `additionalProperties: false` が要り、長さ・個数などの制約は受け付けない。
- 応答の `stop_reason` が `max_tokens` や `refusal` のときは、出力が完結していない。
- 公式の TypeScript SDK (`@anthropic-ai/sdk`) は、既定で自動のやり直しを行う。0 回にできる。

## Decision

1. モデルの順を設定 (`llm.modelOrder`) にし、既定を `gemini-4-hydrogen` → `gemini-3.8-flash` → `claude-haiku-5-5` にする。`gemini-3.6-flash` と `gemini-3.5-flash-lite` は外す。選定と台本の全段階が、同じ順を使う。
2. 各モデルは、1 つの呼び出しにつき 1 回だけ試す。同じモデルでのやり直し・待ち・周回はしない。通信の失敗、HTTP のエラー、`stop_reason` の失敗、出力が検証 (Zod・台本の検査) に落ちたときは、次のモデルへ進む。検証に落ちた問題は、次のモデルのプロンプトに添える。
3. Claude は公式の SDK で呼ぶ。SDK の自動のやり直しは 0 回にする。構造化出力は `output_config.format`、effort は `medium`、`max_tokens` は 16000 (非ストリーミング)。thinking の指定と、サンプリングの値は送らない。エラーは SDK のエラーの型で見分ける。
4. スキーマは、これまでの簡単にしたスキーマ (Zod から作る) に、オブジェクトごとの `additionalProperties: false` を足して渡す。受け取った JSON は、Gemini と同じ Zod で検証する。
5. `ANTHROPIC_API_KEY` がなければ、Claude を飛ばして警告を出す。`GEMINI_API_KEY` がなければ、Gemini を飛ばす。
6. 1 回の実行の呼び出しの上限 (`llm.maxCallsPerRun`) を 24 回から 18 回にする。選定 1 + 台本 4 の 5 つの呼び出しが、3 つのモデルを順に回って 15 回、スキーマを断られた Gemini の JSON モードへの送り直しの余裕を足して 18 回。1 つのモデルの上限 (`llm.maxCallsPerModel`) は 8 回のまま。
7. `manifest.json` の段階ごとの `llm` に、書いたモデル (`model`・`models`)、呼んだ回数、Claude の入出力のトークン数 (`tokens`) を残す。`retries` は、やり直しをやめたので外す。

Gemini の無料枠を先に使うので、Claude の呼び出しは、Gemini の 2 つが使えないときだけに限られる。

## 追記 (2026-12-03): 文を書く段の順に Claude Sonnet 5.5 を足す

持ち主の判断で、台本の文を書く段 (語り・Shorts の場面・テロップ) は、頭の良いモデルを優先する。見直しなど、ほかの段は上の順のままにする。

- 段ごとの順を設定 (`llm.stageModelOrder`) に持てるようにする。書いていない段は `llm.modelOrder` を使う。
- 既定の順は、文を書く段 (`write`) が `gemini-4-hydrogen` → `claude-sonnet-5-5` → `gemini-3.8-flash` → `claude-haiku-5-5`。題材選び・事実の整理・構成・見直しは `gemini-4-hydrogen` → `gemini-3.8-flash` → `claude-haiku-5-5`。各モデルは 1 回ずつで、待ちと周回はしない。
- 前の段階で失敗したモデルは、後の段階では、その段の順の最後に回す。
- Claude Sonnet 5.5 の API 名は `claude-sonnet-5-5` (日付の接尾辞はない)。単価は入力 $2・出力 $10 / 100 万トークン (一律)。公式のドキュメントで 2026-12-03 に確かめた。
- Sonnet 5.5 は、thinking の既定が adaptive、effort の既定が `high`。`thinking: {"type": "disabled"}` と `thinking.budget_tokens` は 400 のエラーになる。thinking は指定せず、`output_config.effort` を `medium` と明示する。サンプリングの値は送らない。
- `llm.maxCallsPerRun` を 18 回から 20 回にする。すべての呼び出しが全モデルを順に回る最悪で、文を書く段が 4 つ、ほかの 4 つが 3 つずつの 16 回。JSON モードへの送り直しの余裕を足す。
- 文を書く段で Gemini 4 が使えないとき、有料の Sonnet が呼ばれる。Sonnet は、Haiku の 20 倍の単価なので、費用の目安はログの概算と `manifest.json` のトークン数で見る。

## Alternatives

- **Claude を先にする**: 品質と可用性は高いが、毎回有料になる。無料枠があるうちは Gemini を先にするほうが安い。
- **これまでどおり、待ってやり直す**: 混雑が長引くと、実行の時間が延び、失敗した呼び出しが無料枠を使う。
- **`thinking.budget_tokens` を送る**: Haiku 5.5 ではエラーになる。adaptive のまま、effort で深さを決める。
- **生の HTTP (fetch) で呼ぶ**: エラーの型・応答の型・タイムアウトを自前で持つことになる。公式の SDK を使う。
- **Groq を予備にする**: 設計メモの当初の案にあったが、今回の変更の範囲に入れない。

## Risks / Negative

- Claude の呼び出しは有料。Gemini が長く使えない日は、毎回の実行が Claude で動く。概算の費用はログに出す。上限の目安は、`llm.maxCallsPerRun` と `maxCallsPerModel` で抑える。
- 同じモデルでやり直さないので、一瞬の失敗でも次のモデルへ回る。Gemini の無料枠は、失敗した呼び出しも数えるので、回数は減るが、品質の違うモデルで書く台本が混ざることがある。台本の段階は、成功したモデルから続ける。
- Sonnet 5.5 は Haiku 5.5 より単価が高い。Gemini 4 が使えない日は、台本の文を書く段が毎回 Sonnet になる。
- Haiku 5.5 のトークンは、以前の Haiku より約 30% 多く数えられる。単価と上限は、見直すときに公式の料金のページを確かめる。
- Claude の構造化出力が、台本のスキーマ (`anyOf` を含む) を受け付けるかは、本物の API で確かめていない。テストはモックで、手元の確認は README の手順で行う。
