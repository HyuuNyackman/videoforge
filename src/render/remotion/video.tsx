import {
  AbsoluteFill,
  Html5Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { lineSpanInSegment, segmentSpan, timelineFrames } from "../frames.js";
import type { Bgm, RenderInput, Timeline } from "../schema.js";
import { wrapSubtitle } from "../subtitle.js";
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

function Subtitle({ text, layout, color }: { text: string; layout: Layout; color: string }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  const s = SIZES[layout];
  return (
    <div
      style={{
        position: "absolute",
        left: s.pad,
        right: s.pad,
        bottom: s.subtitleBottom,
        textAlign: "center",
        fontSize: s.subtitle,
        fontWeight: 700,
        lineHeight: 1.45,
        color,
        opacity,
        // 背景が明るくても読めるよう、縁を付ける
        textShadow: "0 0 8px rgba(0,0,0,0.55), 0 2px 4px rgba(0,0,0,0.6)",
        whiteSpace: "nowrap",
      }}
    >
      {wrapSubtitle(text, s.subtitleWidth).map((row, i) => (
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
export function VideoComposition({ input, format }: { input: RenderInput; format: Format }) {
  const layout: Layout = format === "landscape" ? "landscape" : "portrait";
  const timeline = timelineOf(input, format);
  const theme = pickTheme(input.theme, input.topic.title);
  const s = SIZES[layout];
  return (
    <AbsoluteFill style={background(theme)}>
      {input.bgm ? <Background bgm={input.bgm} /> : null}
      {timeline.segments.map((segment) => {
        const span = segmentSpan(segment);
        return (
          <Sequence key={segment.id} from={span.from} durationInFrames={span.durationInFrames}>
            <AbsoluteFill style={{ padding: s.pad, paddingBottom: s.subtitleBottom + 180 }}>
              {segment.heading === undefined ? null : (
                <div
                  style={{
                    fontSize: s.heading,
                    fontWeight: 800,
                    color: theme.accent,
                    marginBottom: 40,
                  }}
                >
                  {segment.heading}
                </div>
              )}
              <div
                style={{
                  flex: 1,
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
                  <Subtitle text={line.text} layout={layout} color={theme.text} />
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
