import type { MechanismActor, MechanismStep } from "./scene.js";

// 仕組みの場面のテスト用の図 (性質の違う 3 つ)。

const actor = (id: string, icon: string, label: string, group?: number): MechanismActor => ({
  id,
  icon,
  label,
  ...(group === undefined ? {} : { group }),
});

/** 分散学習: サーバーが中心で、周りの PC は同じ仲間 */
export const TRAINING = {
  actors: [
    actor("srv", "server", "サーバー", 0),
    actor("pc1", "laptop", "PC1", 1),
    actor("pc2", "laptop", "PC2", 1),
    actor("pc3", "laptop", "PC3", 1),
  ],
  steps: [
    {
      verb: "broadcast",
      from: "srv",
      targets: ["pc1", "pc2", "pc3"],
      item: "モデル",
      lineId: "a1",
    },
    { verb: "process", targets: ["pc1", "pc2", "pc3"], lineId: "a1" },
    { verb: "gather", targets: ["pc1", "pc2", "pc3"], to: "srv", item: "差分", lineId: "a2" },
    { verb: "compare", targets: ["pc1", "pc2", "pc3"], lineId: "a2" },
    { verb: "reject", from: "pc3", lineId: "a2" },
    { verb: "merge", targets: ["pc1", "pc2"], to: "srv", lineId: "a2" },
  ] satisfies MechanismStep[],
};

/** CI のパイプライン: 組がなく、前から順につながる */
export const PIPELINE = {
  actors: [
    actor("dev", "user", "開発者"),
    actor("repo", "git-branch", "リポジトリ"),
    actor("ci", "server", "CI"),
    actor("test", "check", "テスト"),
    actor("reg", "package", "レジストリ"),
    actor("prod", "cloud", "本番"),
  ],
  steps: [
    { verb: "send", from: "dev", to: "repo", item: "コード", lineId: "p1" },
    { verb: "send", from: "repo", to: "ci", item: "通知", lineId: "p1" },
    { verb: "process", from: "ci", lineId: "p2" },
    { verb: "send", from: "ci", to: "test", item: "ビルド", lineId: "p2" },
    { verb: "store", from: "test", to: "reg", item: "成果物", lineId: "p3" },
    { verb: "send", from: "reg", to: "prod", item: "配備", lineId: "p3" },
  ] satisfies MechanismStep[],
};

/** 認証の流れ: 立場 (組) が分かれている */
export const AUTH = {
  actors: [
    actor("user", "user", "利用者", 0),
    actor("app", "monitor", "アプリ", 1),
    actor("auth", "key", "認証サーバー", 2),
    actor("api", "server", "API", 2),
  ],
  steps: [
    { verb: "send", from: "user", to: "app", item: "ログイン", lineId: "b1" },
    { verb: "send", from: "app", to: "auth", item: "案内", lineId: "b1" },
    { verb: "send", from: "auth", to: "app", item: "コード", lineId: "b2" },
    { verb: "transform", from: "app", to: "auth", item: "トークン", lineId: "b2" },
    { verb: "send", from: "app", to: "api", item: "トークン", lineId: "b3" },
    { verb: "send", from: "api", to: "app", item: "情報", lineId: "b3" },
  ] satisfies MechanismStep[],
};
