import { createElement as h, type ReactElement } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type { RenderInput } from "../schema.js";

// 計測用の仮の Composition。単色の背景に、節の見出しと字幕を出し、セリフごとに音声を鳴らす。
// 画面の部品 (カード・箇条書き・コード) はまだ描かない。JSX を使わないのは、
// この段階では `.ts` のままでよいようにするため。

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

const frames = (ms: number) => Math.round((ms / 1000) * FPS);

const THEMES: Record<string, { background: string; color: string }> = {
  dark: { background: "#14171f", color: "#f2f4f8" },
  light: { background: "#f6f7fa", color: "#1b1f2a" },
};

export function totalFrames(input: RenderInput): number {
  return Math.max(1, frames(input.landscape.durationMs));
}

function Fade({ children }: { children: ReactElement }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 6], [0, 1], { extrapolateRight: "clamp" });
  return h("div", { style: { opacity } }, children);
}

export function PocComposition({ input }: { input: RenderInput }) {
  const theme = THEMES[input.theme] ?? THEMES["dark"]!;
  return h(
    AbsoluteFill,
    { style: { backgroundColor: theme.background, color: theme.color, fontFamily: "sans-serif" } },
    ...input.landscape.segments.map((segment) =>
      h(
        Sequence,
        {
          key: segment.id,
          from: frames(segment.startMs),
          durationInFrames: Math.max(1, frames(segment.durationMs)),
        },
        segment.heading === undefined
          ? null
          : h(
              "div",
              {
                style: { position: "absolute", top: 80, left: 100, fontSize: 64, fontWeight: 700 },
              },
              segment.heading,
            ),
        ...segment.lines.map((line) =>
          h(
            // Sequence の `from` は親の Sequence の先頭からの相対になる
            Sequence,
            {
              key: line.id,
              from: frames(line.startMs - segment.startMs),
              durationInFrames: Math.max(1, frames(line.durationMs)),
            },
            h(Html5Audio, { src: staticFile(`audio/${line.id}.wav`) }),
            h(
              "div",
              {
                style: {
                  position: "absolute",
                  left: 160,
                  right: 160,
                  bottom: 120,
                  fontSize: 56,
                  lineHeight: 1.5,
                  textAlign: "center",
                },
              },
              h(Fade, { children: h("span", null, line.text) }),
            ),
          ),
        ),
      ),
    ),
  );
}
