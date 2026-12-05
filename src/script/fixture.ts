import type { Script } from "../core/script-schema.js";

/**
 * dry-run が返す決まった台本。キーなしで、後ろの段階 (音声・描画) の動作を確かめるために使う。
 * 題材の中身とは関係のない文だけで、元の本文と重ならない。
 */
export function fixtureScript(topicKey: string): Script {
  const line = (id: string, text: string) => ({ id, speaker: "narrator", text });
  return {
    schemaVersion: 1,
    topicKey,
    speakers: [{ id: "narrator", role: "解説役 (AI)" }],
    sections: [
      {
        id: "s1",
        role: "hook",
        heading: "今日の題材",
        visual: { component: "title", heading: "今日の題材", sub: "サンプルの台本" },
        lines: [line("s1-l1", "これは動作確認のための、決まった台本です。")],
      },
      {
        id: "s2",
        role: "overview",
        heading: "概要",
        visual: { component: "repoCard" },
        lines: [
          line("s2-l1", "題材のカードと、短い説明が画面に出ます。"),
          line("s2-l2", "Zod で形を確かめてから、次の段階へ渡します。"),
        ],
      },
      {
        id: "s3",
        role: "usecase",
        heading: "使いどころ",
        visual: { component: "bullets", items: ["下調べ", "社内の共有"] },
        lines: [line("s3-l1", "動画の流れを確かめるときに使えます。")],
      },
      {
        id: "s4",
        role: "caveat",
        heading: "注意点",
        visual: { component: "stat", value: "0", label: "本物の API の呼び出し" },
        lines: [line("s4-l1", "中身は実際の題材の解説ではない点に気をつけてください。")],
      },
    ],
    pronunciations: [{ surface: "Zod", reading: "ゾッド" }],
    shorts: {
      sectionIds: ["s3", "s4"],
      hook: line("sh-hook", "動作確認の台本を、短くお見せします。"),
      outro: line("sh-outro", "動作確認の台本は、ここまでです。"),
    },
    metadata: {
      title: "Zod で作る動作確認用の台本",
      thumbnailText: "動作確認",
      shortsTitle: "動作確認用の台本 (Shorts)",
      summary: "dry-run で使う、決まった台本です。",
      tags: ["テスト"],
    },
  };
}
