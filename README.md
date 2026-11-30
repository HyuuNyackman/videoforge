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
