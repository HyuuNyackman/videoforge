import type { Timeline, TimelineLine, TimelineSegment } from "./schema.js";

/** 動画のフレームレート。横・Shorts・計測で共通。 */
export const FPS = 30;

/** 横の本編 */
export const LANDSCAPE = { width: 1920, height: 1080 } as const;
/** Shorts (縦) */
export const PORTRAIT = { width: 1080, height: 1920 } as const;
/** サムネイル。YouTube の推奨 (16:9) の大きさ */
export const THUMBNAIL = { width: 1280, height: 720 } as const;

/** ミリ秒を、いちばん近いフレームの番号にする。 */
export function msToFrame(ms: number, fps = FPS): number {
  return Math.round((ms / 1000) * fps);
}

/**
 * 開始と終わりをそれぞれ丸めて、`from` と長さにする。
 * 長さだけを丸めると、続く区間の間に 1 フレームの隙間や重なりが出るため。
 * 長さは 1 フレーム以上にする。
 */
export function spanFrames(startMs: number, durationMs: number, fps = FPS) {
  const from = msToFrame(startMs, fps);
  const end = msToFrame(startMs + durationMs, fps);
  return { from, durationInFrames: Math.max(1, end - from) };
}

/** タイムライン全体のフレーム数。最後のセリフの終わりまでを必ず含める。 */
export function timelineFrames(timeline: Timeline, fps = FPS): number {
  let end = msToFrame(timeline.durationMs, fps);
  for (const segment of timeline.segments) {
    const s = spanFrames(segment.startMs, segment.durationMs, fps);
    end = Math.max(end, s.from + s.durationInFrames);
    for (const line of segment.lines) {
      const l = spanFrames(line.startMs, line.durationMs, fps);
      end = Math.max(end, l.from + l.durationInFrames);
    }
  }
  return Math.max(1, end);
}

/** 区間の、動画の先頭からのフレーム。 */
export function segmentSpan(segment: TimelineSegment, fps = FPS) {
  return spanFrames(segment.startMs, segment.durationMs, fps);
}

/**
 * セリフの、区間の先頭からのフレーム (Remotion の `Sequence` の `from` は、
 * 親の `Sequence` の先頭からの相対になるため)。
 */
export function lineSpanInSegment(segment: TimelineSegment, line: TimelineLine, fps = FPS) {
  const seg = segmentSpan(segment, fps);
  const l = spanFrames(line.startMs, line.durationMs, fps);
  return { from: l.from - seg.from, durationInFrames: l.durationInFrames };
}
