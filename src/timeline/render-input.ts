import type { Topic } from "../core/types.js";
import type { RenderInput } from "../render/schema.js";

/** 題材のカードに出す文字。表示用の文字列にして渡す。 */
export function topicCard(topic: Topic): RenderInput["topic"] {
  const facts: RenderInput["topic"]["facts"] = [];
  if (topic.stars !== undefined)
    facts.push({ label: "星", value: topic.stars.toLocaleString("en-US") });
  if (topic.language !== undefined) facts.push({ label: "言語", value: topic.language });
  if (topic.license !== undefined) facts.push({ label: "ライセンス", value: topic.license });
  return {
    kind: topic.kind,
    title: topic.title,
    ...(topic.description === undefined ? {} : { description: topic.description }),
    facts,
  };
}
