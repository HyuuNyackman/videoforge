// 全パターンで使い回す部品: 横の配置の決まり、入りの動き、字幕の文字、アイコン。
// 色・背景・枠・光は、パターンごとのファイルで描く (ここには入れない)。
import type { CSSProperties } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { splitSubtitle } from "./content.js";

export { Icon, type IconName } from "./icons.js";
export { HOOK, chapterLabel, splitSubtitle, type HookContent } from "./content.js";

/**
 * 横の本編 (1920×1080) の配置。字幕の帯 (`subtitleTop`〜`subtitleBottom`) と、
 * パネルの領域 (`panelTop`〜`panelBottom`) を重ねない。左右は `side` だけ空ける。
 * 進み具合の帯は、いちばん下 (1036〜1080) に置く。
 */
export const LANDSCAPE = {
  width: 1920,
  height: 1080,
  side: 96,
  headerTop: 52,
  panelTop: 170,
  panelBottom: 790,
  subtitleTop: 818,
  subtitleBottom: 1036,
} as const;

/** 入りの動き: spring の 0→1。`delay` はフレーム。静止画 (45 フレーム目) ではほぼ 1 */
export function useEnter(delay: number, damping = 14): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping, stiffness: 160, mass: 0.7 } });
}

/**
 * 字幕の文字だけを描く (板・帯・位置は呼ぶ側)。強調の語に `emStyle` を当て、`\n` で改行する。
 */
export function SubtitleText({
  text,
  style,
  emStyle,
}: {
  text: string;
  style?: CSSProperties;
  emStyle: CSSProperties;
}) {
  return (
    <span style={style}>
      {splitSubtitle(text).map((p, i) =>
        p.kind === "br" ? (
          <br key={i} />
        ) : p.kind === "em" ? (
          <span key={i} style={emStyle}>
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  );
}
