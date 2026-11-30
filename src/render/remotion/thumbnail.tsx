import { AbsoluteFill } from "remotion";
import type { RenderInput } from "../schema.js";
import { pickTheme } from "../theme.js";
import { FONT_FAMILY, background } from "./style.js";

const KIND_LABEL = {
  repo: "注目のリポジトリ",
  article: "注目の記事",
  product: "注目のプロダクト",
  news: "ニュース",
};

/** サムネイル。テーマの色と題材の文字だけで作る (スクリーンショット・ロゴ・外の画像は使わない)。 */
export function Thumbnail({ input }: { input: RenderInput }) {
  const theme = pickTheme(input.theme, input.topic.title);
  const fontSize = input.topic.title.length > 28 ? 76 : 100;
  return (
    <AbsoluteFill style={{ ...background(theme), fontFamily: FONT_FAMILY, padding: 70 }}>
      <div
        style={{
          alignSelf: "flex-start",
          background: theme.accent,
          color: theme.onAccent,
          borderRadius: 999,
          padding: "10px 36px",
          fontSize: 44,
          fontWeight: 800,
        }}
      >
        {KIND_LABEL[input.topic.kind]}
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          fontSize,
          fontWeight: 900,
          lineHeight: 1.25,
          wordBreak: "auto-phrase",
        }}
      >
        {input.topic.title}
      </div>
      <div style={{ display: "flex", gap: 20 }}>
        {input.topic.facts.slice(0, 3).map((fact) => (
          <div
            key={fact.label}
            style={{
              background: theme.panel,
              borderRadius: 20,
              padding: "10px 28px",
              fontSize: 40,
            }}
          >
            {fact.label} <b style={{ color: theme.accent }}>{fact.value}</b>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}
