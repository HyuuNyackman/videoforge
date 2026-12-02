import {
  AbsoluteFill,
  Html5Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { lineSpanInSegment, segmentSpan, timelineFrames } from "../frames.js";
import {
  HEADING_LINE_HEIGHT,
  SUBTITLE_LINE_HEIGHT,
  panelKind,
  segmentLayout,
  subtitleRows,
  type Rect,
} from "../layout.js";
import type { Bgm, RenderInput, Timeline } from "../schema.js";
import { sanitizeRenderInput } from "../text.js";
import { pickTheme } from "../theme.js";
import { SIZES, background, type Layout } from "./style.js";
import { VisualView } from "./visuals.js";

export interface VideoProps extends Record<string, unknown> {
  input: RenderInput | null;
}

/** 横の本編 (`landscape`) か Shorts (`shorts`) の、描画する側のタイムライン。 */
export type Format = "landscape" | "shorts";

export function timelineOf(input: RenderInput, format: Format): Timeline {
  if (format === "landscape") return input.landscape;
  if (input.shorts === undefined) throw new Error("入力に Shorts がありません");
  return input.shorts;
}

/** `calculateMetadata` が使う長さ。入力から決まる。 */
export function durationFor(input: RenderInput, format: Format): number {
  return timelineFrames(timelineOf(input, format));
}

function Subtitle({
  text,
  layout,
  color,
  area,
}: {
  text: string;
  layout: Layout;
  color: string;
  area: Rect;
}) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  const s = SIZES[layout];
  const rows = subtitleRows(text, layout);
  return (
    <div
      style={{
        position: "absolute",
        left: area.x,
        width: area.width,
        // 区間でいちばん長いセリフの行数ぶんの領域の下端にそろえる (字幕は、領域の外に出ない)
        top: area.y,
        height: area.height,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        textAlign: "center",
        fontSize: s.subtitle,
        fontWeight: 700,
        lineHeight: SUBTITLE_LINE_HEIGHT,
        color,
        opacity,
        // 背景が明るくても読めるよう、縁を付ける
        textShadow: "0 0 8px rgba(0,0,0,0.55), 0 2px 4px rgba(0,0,0,0.6)",
        whiteSpace: "nowrap",
      }}
    >
      {rows.map((row, i) => (
        <div key={i}>{row}</div>
      ))}
    </div>
  );
}

function Background({ bgm }: { bgm: Bgm }) {
  // 動画の長さより短い曲は繰り返す。`bgm/` は入力のディレクトリ (publicDir) の中
  return <Html5Audio src={staticFile(`bgm/${bgm.file}`)} volume={bgm.volume} loop />;
}

function Progress({ total, color }: { total: number; color: string }) {
  const frame = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: 0, bottom: 0, height: 8, width: "100%" }}>
      <div style={{ height: 8, width: `${(frame / total) * 100}%`, background: color }} />
    </div>
  );
}

/**
 * 本編 (横) と Shorts (縦) の共通の本体。Shorts は、台本が選んだ節を
 * 縦の構図 (見出しを上、部品を中、字幕を下) で組み直したもの。
 */
export function VideoComposition({
  input: rawInput,
  format,
}: {
  input: RenderInput;
  format: Format;
}) {
  // 画面に出す文字から、文字参照やタグなどのマークアップを取り除く
  const input = sanitizeRenderInput(rawInput);
  const layout: Layout = format === "landscape" ? "landscape" : "portrait";
  const timeline = timelineOf(input, format);
  const theme = pickTheme(input.theme, input.topic.title);
  const s = SIZES[layout];
  return (
    <AbsoluteFill style={background(theme)}>
      {input.bgm ? <Background bgm={input.bgm} /> : null}
      {timeline.segments.map((segment) => {
        const span = segmentSpan(segment);
        const subtitleLines = Math.max(
          1,
          ...segment.lines.map((line) => subtitleRows(line.text, layout).length),
        );
        const place = segmentLayout({
          layout,
          kind: panelKind(segment.visual),
          heading: segment.heading,
          subtitleLines,
        });
        return (
          <Sequence key={segment.id} from={span.from} durationInFrames={span.durationInFrames}>
            <AbsoluteFill>
              {place.heading === null ? null : (
                <div
                  style={{
                    position: "absolute",
                    left: place.heading.x,
                    top: place.heading.y,
                    width: place.heading.width,
                    fontSize: s.heading,
                    lineHeight: HEADING_LINE_HEIGHT,
                    fontWeight: 800,
                    color: theme.accent,
                    whiteSpace: "nowrap",
                  }}
                >
                  {place.headingRows.map((row, i) => (
                    <div key={i}>{row}</div>
                  ))}
                </div>
              )}
              <div
                style={{
                  position: "absolute",
                  left: place.panel.x,
                  top: place.panel.y,
                  width: place.panel.width,
                  height: place.panel.height,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "center",
                }}
              >
                <VisualView
                  visual={segment.visual}
                  topic={input.topic}
                  theme={theme}
                  layout={layout}
                  area={place.panel}
                />
              </div>
            </AbsoluteFill>
            {segment.lines.map((line) => {
              const lineSpan = lineSpanInSegment(segment, line);
              return (
                <Sequence
                  key={line.id}
                  from={lineSpan.from}
                  durationInFrames={lineSpan.durationInFrames}
                >
                  <Html5Audio src={staticFile(`audio/${line.id}.wav`)} />
                  <Subtitle
                    text={line.text}
                    layout={layout}
                    color={theme.text}
                    area={place.subtitle}
                  />
                </Sequence>
              );
            })}
          </Sequence>
        );
      })}
      <Progress total={timelineFrames(timeline)} color={theme.accent} />
    </AbsoluteFill>
  );
}
