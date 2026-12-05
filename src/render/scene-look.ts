import { TITLE_MAX } from "./scene.js";
import { paletteFor, patternFor, type BackdropPattern, type ScenePalette } from "./scene-colors.js";
import type { TopicCard, Timeline } from "./schema.js";

// 題材から決まる、動画 1 本の見た目 (主色・背景の模様) と、つかみ・締めに入れる題の言葉。

export interface TopicLook extends ScenePalette {
  pattern: BackdropPattern;
  /** 題が無いときに使う、題材の名前 (短くしたもの) */
  name: string;
}

/** 題材の名前を、題の字数の上限に収める */
export function topicName(topic: Pick<TopicCard, "title" | "thumbnail">): string {
  return [...(topic.thumbnail ?? topic.title).trim()].slice(0, TITLE_MAX).join("");
}

export function lookOf(topic: TopicCard): TopicLook {
  const name = topicName(topic);
  return {
    ...paletteFor(topic.title),
    pattern: patternFor(topic.title, topic.description, ...topic.facts.map((f) => f.value)),
    name,
  };
}

/**
 * 場面の入力に、題材から決まる値を入れる。
 * - 題の無いつかみには、題材の名前を題にする。
 * - 締めには、冒頭の題の言葉を入れる。つながりが主題のときだけ、輪を出す。
 */
export function withTopicLook(timeline: Timeline, look: TopicLook): Timeline {
  const hookTitle = timeline.segments
    .map((segment) => segment.visual)
    .find((visual) => visual?.component === "hook" && visual.title !== undefined);
  const title = hookTitle?.component === "hook" ? (hookTitle.title ?? look.name) : look.name;
  return {
    ...timeline,
    segments: timeline.segments.map((segment) => {
      const visual = segment.visual;
      if (visual?.component === "hook") {
        return { ...segment, visual: { ...visual, title: visual.title ?? look.name } };
      }
      if (visual?.component === "outro") {
        return {
          ...segment,
          visual: {
            ...visual,
            title: visual.title ?? title,
            ...(look.pattern === "network" ? { ring: true } : {}),
          },
        };
      }
      return segment;
    }),
  };
}
