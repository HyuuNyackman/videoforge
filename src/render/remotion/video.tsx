import { Fragment } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { captionBandHeight, maxCaptionRows } from "../caption-layout.js";
import { FPS, lineSpanInSegment, segmentSpan, timelineFrames } from "../frames.js";
import {
  HEADING_LINE_HEIGHT,
  CANVAS,
  SUBTITLE_LINE_HEIGHT,
  panelKind,
  segmentLayout,
  subtitleRows,
  type Rect,
} from "../layout.js";
import type { Bgm, RenderInput, Timeline } from "../schema.js";
import { lookOf, withTopicLook } from "../scene-look.js";
import { hasScenes, timelineSceneEvents } from "../scene-timing.js";
import { SFX_SECONDS, buildSfxCues, speechFrameRanges, type SfxCue } from "../sfx.js";
import { sanitizeRenderInput } from "../text.js";
import { NEON_THEME, pickTheme } from "../theme.js";
import { Caption } from "./caption.js";
import { DotField, PatternLayer, SceneMotion } from "./motion.js";
import { LookProvider, useLook } from "./palette.js";
import { C, alpha } from "./neon.js";
import { SFX_URLS } from "./sfx.js";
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

/** 場面の動きに合わせた効果音。音ごとに、鳴らす時刻から短い区間を作って重ねる */
function SoundEffects({ cues }: { cues: readonly SfxCue[] }) {
  return (
    <>
      {cues.map((cue, i) => (
        <Sequence
          key={i}
          from={cue.frame}
          durationInFrames={Math.ceil(SFX_SECONDS[cue.sound] * FPS) + 1}
          layout="none"
        >
          <Html5Audio src={SFX_URLS[cue.sound]} volume={cue.volume} />
        </Sequence>
      ))}
    </>
  );
}

/**
 * 場面の背景: 中央が明るい暗い青に、点の格子と漂う粒。
 * 数字の場面のあいだは、背景の動きも止める (`frozen` のフレーム数だけ、時刻を進めない)。
 */
function Backdrop({
  width,
  height,
  frozen,
  emphasis,
}: {
  width: number;
  height: number;
  frozen: readonly [number, number][];
  /** 背景の模様を強める区間 (締め) */
  emphasis: readonly [number, number][];
}) {
  const frame = useCurrentFrame();
  // 模様は、ふだんは弱く、締めの区間では強くする
  const strength = emphasis.reduce(
    (best, [from, to]) =>
      Math.max(
        best,
        interpolate(frame, [from, from + 20, to], [0.5, 1, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        }),
      ),
    0.5,
  );
  const stopped = frozen.reduce(
    (sum, [from, to]) => sum + Math.max(0, Math.min(frame, to) - from),
    0,
  );
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse 85% 62% at 50% 40%, ${C.glow} 0%, ${C.bg} 100%)`,
      }}
    >
      <PatternLayer width={width} height={height} t={frame - stopped} strength={strength} />
      <DotField width={width} height={height} t={frame - stopped} />
    </AbsoluteFill>
  );
}

/** 走査線と、ゆっくり流れる明るい帯、周辺の暗がり */
function Scanlines({ height }: { height: number }) {
  const frame = useCurrentFrame();
  const look = useLook();
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <AbsoluteFill
        style={{
          background:
            "repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.16) 1px, transparent 1px, transparent 4px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          width: "100%",
          height: 220,
          top: ((frame * 7) % (height + 500)) - 300,
          background: `linear-gradient(180deg, transparent, ${alpha(look.main, 0.05)}, transparent)`,
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse 85% 80% at 50% 50%, transparent 55%, rgba(0,0,8,0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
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
  const rawTimeline = timelineOf(input, format);
  // 場面の型を使う Shorts は、ネオン HUD の見た目にする
  const neon = format === "shorts" && hasScenes(rawTimeline);
  // 題材から、動画の主色・背景の模様と、つかみ・締めの題の言葉を決める
  const look = lookOf(input.topic);
  const timeline = neon ? withTopicLook(rawTimeline, look) : rawTimeline;
  const theme = neon ? NEON_THEME : pickTheme(input.theme, input.topic.title);
  const s = SIZES[layout];
  // 効果音は、場面の型を使う Shorts にだけ付ける (横の本編にはまだ場面の型が無い)
  const sfxCues =
    neon && input.sfx
      ? buildSfxCues(timelineSceneEvents(timeline), speechFrameRanges(timeline), {
          enabled: true,
          ...input.sfx,
        })
      : [];
  // 字幕・テロップの帯: 場面の Shorts は既定で出さない (画面だけで分かるようにする)。入力で戻せる
  const showText = input.subtitles ?? !neon;
  const captions = timeline.segments.flatMap((segment) =>
    segment.lines.flatMap((line) => (line.caption === undefined ? [] : [line.caption])),
  );
  const bandHeight =
    captions.length === 0
      ? undefined
      : captionBandHeight(maxCaptionRows(captions, CANVAS[layout].width - s.pad * 2));
  return (
    <LookProvider value={look}>
      <AbsoluteFill style={background(theme)}>
        {neon ? (
          <Backdrop
            width={CANVAS[layout].width}
            height={CANVAS[layout].height}
            emphasis={timeline.segments.flatMap((segment) =>
              segment.visual?.component === "outro"
                ? [
                    [
                      segmentSpan(segment).from,
                      segmentSpan(segment).from + segmentSpan(segment).durationInFrames,
                    ] as [number, number],
                  ]
                : [],
            )}
            frozen={timeline.segments.flatMap((segment, i) => {
              if (segment.visual?.component !== "counter") return [];
              const span = segmentSpan(segment);
              const next = timeline.segments[i + 1];
              const end =
                next === undefined ? span.from + span.durationInFrames : segmentSpan(next).from;
              return [[span.from, end] as [number, number]];
            })}
          />
        ) : null}
        {input.bgm ? <Background bgm={input.bgm} /> : null}
        {sfxCues.length > 0 ? <SoundEffects cues={sfxCues} /> : null}
        {timeline.segments.map((segment, segmentIndex) => {
          const span = segmentSpan(segment);
          // 場面の Shorts は、次の区間が始まるまで、いまの場面を出し続ける (区間の間に空白を出さない)
          const next = timeline.segments[segmentIndex + 1];
          const extend =
            neon && next !== undefined
              ? Math.max(0, segmentSpan(next).from - (span.from + span.durationInFrames))
              : 0;
          const subtitleLines = Math.max(
            1,
            ...segment.lines.map((line) => subtitleRows(line.text, layout).length),
          );
          const place = segmentLayout({
            layout,
            kind: panelKind(segment.visual),
            heading: segment.heading,
            subtitleLines,
            ...(showText ? {} : { noSubtitle: true }),
            ...(bandHeight === undefined ? {} : { subtitleHeight: bandHeight }),
          });
          return (
            <Sequence
              key={segment.id}
              from={span.from}
              durationInFrames={span.durationInFrames + extend}
            >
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
                  <SceneMotion visual={neon ? segment.visual : undefined} area={place.panel}>
                    <VisualView
                      visual={segment.visual}
                      topic={input.topic}
                      theme={theme}
                      layout={layout}
                      area={place.panel}
                      frames={span.durationInFrames}
                    />
                  </SceneMotion>
                </div>
              </AbsoluteFill>
              {segment.lines.map((line) => {
                const lineSpan = lineSpanInSegment(segment, line);
                return (
                  <Fragment key={line.id}>
                    <Sequence from={lineSpan.from} durationInFrames={lineSpan.durationInFrames}>
                      <Html5Audio src={staticFile(`audio/${line.id}.wav`)} />
                    </Sequence>
                    {!showText ? null : (
                      // 字幕とテロップは、次の区間が始まるまで出し続ける
                      <Sequence
                        from={lineSpan.from}
                        durationInFrames={lineSpan.durationInFrames + extend}
                      >
                        {line.caption === undefined ? (
                          <Subtitle
                            text={line.text}
                            layout={layout}
                            color={theme.text}
                            area={place.subtitle}
                          />
                        ) : (
                          <Caption
                            caption={line.caption}
                            highlights={line.highlights ?? []}
                            area={place.subtitle}
                          />
                        )}
                      </Sequence>
                    )}
                  </Fragment>
                );
              })}
            </Sequence>
          );
        })}
        {neon ? <Scanlines height={CANVAS[layout].height} /> : null}
        <Progress total={timelineFrames(timeline)} color={neon ? look.main : theme.accent} />
      </AbsoluteFill>
    </LookProvider>
  );
}
