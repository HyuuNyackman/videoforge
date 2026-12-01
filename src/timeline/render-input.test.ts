import { describe, expect, it } from "vitest";
import { fixtureScript } from "../script/fixture.js";
import { topic } from "../script/testing.js";
import { displayTitle, topicCard } from "./render-input.js";

describe("topicCard の題", () => {
  it("台本に題があれば、台本の題を使う", () => {
    const script = fixtureScript(topic.key);
    expect(topicCard(topic, script).title).toBe(script.metadata.title);
    expect(script.metadata.title).not.toBe(topic.title);
  });

  it("台本の題が空なら、元の題を使う", () => {
    const script = fixtureScript(topic.key);
    script.metadata.title = "  ";
    expect(displayTitle(topic, script)).toBe(topic.title);
  });
});
