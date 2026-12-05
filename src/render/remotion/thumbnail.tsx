import { AbsoluteFill } from "remotion";
import { THUMBNAIL } from "../frames.js";
import type { RenderInput } from "../schema.js";
import { sanitizeRenderInput } from "../text.js";
import { fitTitle } from "../title-fit.js";
import { pickTheme } from "../theme.js";
import { background } from "./style.js";

const KIND_LABEL = {
  repo: "注目のリポジトリ",
  article: "注目の記事",
  product: "注目のプロダクト",
  news: "ニュース",
};

/** サムネイルの文字の大きさ (大きい順に試す) と、収める行数。短い語句を大きく出す。 */
const THUMBNAIL_FONT_SIZES = [140, 120, 100, 88] as const;
const THUMBNAIL_MAX_LINES = 2;

/** サムネイル。テーマの色と題材の文字だけで作る (スクリーンショット・ロゴ・外の画像は使わない)。 */
export function Thumbnail({ input: rawInput }: { input: RenderInput }) {
  const input = sanitizeRenderInput(rawInput);
  const theme = pickTheme(input.theme, input.topic.title);
  const { fontSize, lines } = fitTitle(input.topic.thumbnail ?? input.topic.title, {
    widthPx: THUMBNAIL.width - 140,
    fontSizes: THUMBNAIL_FONT_SIZES,
    maxLines: THUMBNAIL_MAX_LINES,
  });
  return (
    <AbsoluteFill style={{ ...background(theme), padding: 70 }}>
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
        }}
      >
        <div>
          {lines.map((row, i) => (
            <div key={i}>{row}</div>
          ))}
        </div>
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
