// パターン 1: ネオン HUD の動画。箇条書きは HUD の行 (枠と角の印)。切り替えは走査線。
import { interpolate, useCurrentFrame } from "remotion";
import { Icon, LANDSCAPE, SubtitleText, chapterLabel, useEnter, type IconName } from "../common.js";
import type { BulletsContent } from "../video-content.js";
import { BULLET_ENTER, focusAmount } from "../video-timeline.js";
import type { MockVideo } from "../video.js";

const C = {
  bg: "#05060f",
  glow: "#0d1640",
  cyan: "#00e5ff",
  magenta: "#ff3df2",
  yellow: "#ffd23d",
  text: "#eef7ff",
  muted: "#8fa3c8",
};
const L = LANDSCAPE;
const MONO = "'Share Tech Mono', monospace";

/** HUD の行。今の項目は枠を明るくし、文字を黄色にする */
function HudRow({
  index,
  icon,
  text,
  enterDelay,
  focus,
}: {
  index: number;
  icon: IconName;
  text: string;
  enterDelay: number;
  focus: number;
}) {
  const e = useEnter(enterDelay, 16);
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 32,
        height: 124,
        padding: "0 48px",
        border: `2px solid ${focus > 0 ? C.cyan : "rgba(0,229,255,0.25)"}`,
        background: `rgba(0,229,255,${0.04 + focus * 0.1})`,
        boxShadow: focus > 0 ? `0 0 ${12 + focus * 18}px rgba(0,229,255,${0.3 * focus})` : "none",
        opacity: e,
        transform: `translateX(${(1 - e) * -60}px)`,
      }}
    >
      <span style={{ fontFamily: MONO, fontSize: 40, color: C.magenta }}>
        {String(index + 1).padStart(2, "0")}
      </span>
      <Icon name={icon} size={52} color={focus > 0 ? C.cyan : C.muted} strokeWidth={1.8} />
      <span
        style={{
          fontSize: 56,
          fontWeight: 700,
          color: focus > 0 ? C.yellow : C.text,
          textShadow: focus > 0 ? `0 0 14px rgba(255,210,61,${0.6 * focus})` : "none",
        }}
      >
        {text}
      </span>
    </div>
  );
}

function NeonBullets({ content }: { content: BulletsContent }) {
  const frame = useCurrentFrame();
  const eTitle = useEnter(0, 16);
  const eSub = useEnter(12, 16);
  const focus = [0, 1, 2].map((i) => focusAmount(frame, i as 0 | 1 | 2));
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: `radial-gradient(ellipse 70% 60% at 50% 40%, ${C.glow} 0%, ${C.bg} 100%)`,
        color: C.text,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop,
          display: "flex",
          justifyContent: "space-between",
          fontFamily: MONO,
          fontSize: 30,
          color: C.cyan,
          opacity: eTitle,
        }}
      >
        <span>
          {chapterLabel(content.chapter, content.chapters)} // {content.section}
        </span>
        <span style={{ color: C.muted }}>
          {content.titleLines[0]}
          {content.titleLines[1]}
        </span>
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop + 40,
          display: "flex",
          flexDirection: "column",
          gap: 28,
        }}
      >
        {content.items.map((item, i) => (
          <HudRow
            key={item.text}
            index={i}
            icon={item.icon}
            text={item.text}
            enterDelay={BULLET_ENTER[i] ?? 0}
            focus={focus[i] ?? 0}
          />
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.subtitleTop,
          height: L.subtitleBottom - L.subtitleTop,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: `2px solid ${C.magenta}`,
          background: "rgba(5,6,15,0.85)",
          opacity: eSub,
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{ fontSize: 50, fontWeight: 700, lineHeight: 1.5, color: C.text }}
          emStyle={{ color: C.yellow }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          bottom: 30,
          height: 3,
          background: "rgba(143,163,200,0.25)",
        }}
      >
        <div
          style={{
            width: `${content.chapterProgress * 100}%`,
            height: "100%",
            background: C.cyan,
          }}
        />
      </div>
    </div>
  );
}

/** 切り替え: 黒い覆いと、上から下へ走る 1 本の線 (走査) */
function NeonCover({ cover }: { cover: number }) {
  if (cover <= 0) return null;
  const top = interpolate(cover, [0, 1], [0, 100]);
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <div style={{ position: "absolute", inset: 0, background: C.bg, opacity: cover }} />
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: `${top}%`,
          height: 4,
          background: C.cyan,
          boxShadow: `0 0 24px ${C.cyan}`,
          opacity: 1 - Math.abs(cover - 1) * 0.5,
        }}
      />
    </div>
  );
}

export const video: MockVideo = {
  Bullets: NeonBullets,
  Cover: NeonCover,
};
