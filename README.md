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

初回は、Remotion が使う Chrome Headless Shell と、VOICEVOX のイメージ (公式の CPU 版) を取得するので時間がかかります。この取得の時間も結果に出る (`browserMs`、`pullMs`) ので、ほかの値と分けて見てください。日本語を描くフォントがない環境 (Linux のランナーなど) では、`fonts-noto-cjk` を入れると字幕が文字化けしません (時間の測定には影響しません)。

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
