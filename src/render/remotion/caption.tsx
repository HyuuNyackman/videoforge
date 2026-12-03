import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CAPTION_LINE_HEIGHT, CAPTION_PAD_X, fitCaption, markRows } from "../caption-layout.js";
import type { Rect } from "../layout.js";
import { opticalShiftEm } from "../optical.js";
import { C, alpha, boxGlow, textGlow } from "./neon.js";

/**
 * テロップの帯。語りの要点を大きめの字で出し、光らせる語はネオンの黄色にする。
 * 出るときに、軽く拡大しながら現れる。帯は図の領域の外 (下) にあり、図と重ならない。
 */
export function Caption({
  caption,
  highlights,
  area,
}: {
  caption: string;
  highlights: readonly string[];
  area: Rect;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 12, stiffness: 240, mass: 0.5 } });
  const opacity = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  const { size, rows } = fitCaption(caption, area.width - CAPTION_PAD_X * 2);
  const marked = markRows(caption, rows, highlights);
  return (
    <div
      style={{
        position: "absolute",
        left: area.x,
        top: area.y,
        width: area.width,
        height: area.height,
        boxSizing: "border-box",
        border: `2px solid ${C.magenta}`,
        background: alpha(C.bg, 0.9),
        boxShadow: boxGlow(C.magenta, 0.7),
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        opacity,
        transform: `scale(${0.92 + 0.08 * Math.min(1, pop)})`,
      }}
    >
      {marked.map((runs, i) => (
        <div
          key={i}
          style={{
            fontSize: size,
            lineHeight: CAPTION_LINE_HEIGHT,
            fontWeight: 800,
            color: C.text,
            whiteSpace: "pre",
            textAlign: "center",
            transform: `translateY(${opticalShiftEm(rows[i] ?? "")}em)`,
          }}
        >
          {runs.map((run, j) =>
            run.hot ? (
              <span key={j} style={{ color: C.yellow, textShadow: textGlow(C.yellow, 0.5) }}>
                {run.text}
              </span>
            ) : (
              <span key={j}>{run.text}</span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
