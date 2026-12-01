# プライバシー ポリシー

最終更新日: 2026-12-01

videoforge は、持ち主が自分の YouTube チャンネルに動画を非公開でアップするための、個人用の自動化の道具です。一般の利用者向けのサービスではありません。

## 求める権限

- `youtube.upload`: 動画のアップロード
- `youtube.readonly`: アップした動画の状態の確認 (必要なときだけ)

上の目的以外のデータ (視聴者、コメント、ほかのチャンネルの情報) は、読みも保存もしません。

## トークンの扱い

認証で得たトークンは、持ち主の GitHub の Secrets と手元の環境にだけ置きます。第三者に渡さず、販売もしません。

## Google のユーザーデータ

Google のユーザーデータの扱いは、[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy) (Limited Use の要件を含む) に従います。

## 個人情報

持ち主以外の人の個人情報を集めません。

## 連絡先

このリポジトリの [Issues](https://github.com/HyuuNyackman/videoforge/issues) に書いてください。

---

# Privacy Policy (summary)

Last updated: 2026-12-01

videoforge is a personal automation tool that uploads videos, as private, to its owner's own YouTube channel. It requests the `youtube.upload` scope (uploading videos) and, only when needed, `youtube.readonly` (checking the state of uploaded videos). It does not read or store other data such as viewers, comments, or other channels. Authorization tokens are kept only in the owner's GitHub Secrets and local environment, and are never shared with or sold to third parties. Handling of Google user data follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. No personal information of anyone other than the owner is collected. Contact: [GitHub Issues](https://github.com/HyuuNyackman/videoforge/issues).
