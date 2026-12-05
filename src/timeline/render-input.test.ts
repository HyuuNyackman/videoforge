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

describe("topicCard のサムネイルの文字", () => {
  it("台本のサムネイルの文字を、サムネイルの文字として渡す", () => {
    const script = fixtureScript(topic.key);
    expect(topicCard(topic, script).thumbnail).toBe(script.metadata.thumbnailText);
  });

  it("台本にサムネイルの文字が無い古い台本では、渡さない (描画は題を使う)", () => {
    const script = fixtureScript(topic.key);
    delete script.metadata.thumbnailText;
    expect(topicCard(topic, script).thumbnail).toBeUndefined();
  });
});

describe("topicCard の説明", () => {
  it("HTML の文字参照やタグを取り除いた表示用の文字にする", () => {
    const withHtml = { ...topic, description: "<p>https:&#x2F;&#x2F;a.example&#x2F;x</p>" };
    expect(topicCard(withHtml, fixtureScript(topic.key)).description).toBe("https://a.example/x");
  });
});
