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
