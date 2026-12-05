import type { Script } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import type { RenderInput } from "../render/schema.js";
import { plainText } from "../render/text.js";

/** 動画とサムネイルに出す題。台本の題 (日本語) を使い、空なら題材の元の題にする。 */
export function displayTitle(topic: Pick<Topic, "title">, script: Pick<Script, "metadata">) {
  const title = script.metadata.title.trim();
  return title === "" ? topic.title : title;
}

/** 題材のカードに出す文字。表示用の文字列にして渡す。 */
export function topicCard(topic: Topic, script: Pick<Script, "metadata">): RenderInput["topic"] {
  const facts: RenderInput["topic"]["facts"] = [];
  if (topic.stars !== undefined)
    facts.push({ label: "星", value: topic.stars.toLocaleString("en-US") });
  if (topic.language !== undefined) facts.push({ label: "言語", value: topic.language });
  if (topic.license !== undefined) facts.push({ label: "ライセンス", value: topic.license });
  // 説明は、題材の元の文 (HTML の文字参照やタグを含むことがある) なので、表示用の文字にする
  const description = topic.description === undefined ? "" : plainText(topic.description);
  const thumbnail = script.metadata.thumbnailText?.trim() ?? "";
  return {
    kind: topic.kind,
    title: displayTitle(topic, script),
    ...(thumbnail === "" ? {} : { thumbnail }),
    ...(description === "" ? {} : { description }),
    facts,
  };
}
