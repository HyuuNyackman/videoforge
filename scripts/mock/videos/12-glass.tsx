// パターン 12: グラスモーフィズムの動画。すりガラスは backdrop-filter を使わず、半透明の面と縁の光で描く (動画で重くしないため)。
import { interpolate, useCurrentFrame } from "remotion";
import { Icon, LANDSCAPE, SubtitleText, chapterLabel, useEnter, type IconName } from "../common.js";
import type { BulletsContent } from "../video-content.js";
import { BULLET_ENTER, focusAmount } from "../video-timeline.js";
import type { MockVideo } from "../video.js";

const C = {
  bg: "#0b0e1f",
  violet: "#7b5cff",
  cyan: "#00d4ff",
  pink: "#ff6ad5",
  text: "#ffffff",
  muted: "#b7bdd8",
};
const L = LANDSCAPE;
const GRAD = `linear-gradient(90deg, ${C.cyan}, ${C.pink})`;

/** 地の色の玉。端を透明にして、ぼかしに見せる (filter: blur を使わない) */
function Orb({
  x,
  y,
  size,
  color,
  drift,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
  drift: number;
}) {
  const frame = useCurrentFrame();
  const dx = Math.sin((frame / 150 + drift) * Math.PI * 2) * 60;
  const dy = Math.cos((frame / 170 + drift) * Math.PI * 2) * 40;
  return (
    <div
      style={{
        position: "absolute",
        left: x + dx - size / 2,
        top: y + dy - size / 2,
        width: size,
        height: size,
        borderRadius: "50%",
        background: `radial-gradient(circle, ${color} 0%, ${color}88 35%, transparent 70%)`,
      }}
    />
  );
}

/** 項目の板。今の項目は面と縁を明るくし、左に色の線を出す */
function GlassCard({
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
        padding: "0 44px",
        borderRadius: 32,
        background: `rgba(255,255,255,${0.08 + focus * 0.08})`,
        border: `1px solid rgba(255,255,255,${0.28 + focus * 0.2})`,
        boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
        opacity: e,
        transform: `translateY(${(1 - e) * 30}px)`,
      }}
    >
      <div
        style={{
          width: 14,
          height: 60,
          borderRadius: 7,
          background: GRAD,
          opacity: 0.4 + focus * 0.6,
        }}
      />
      <span style={{ fontSize: 30, fontWeight: 500, color: C.muted, width: 50 }}>
        {String(index + 1).padStart(2, "0")}
      </span>
      <div
        style={{
          width: 72,
          height: 72,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "1px solid rgba(255,255,255,0.28)",
          background: "rgba(255,255,255,0.08)",
        }}
      >
        <Icon name={icon} size={38} color={C.text} strokeWidth={1.8} />
      </div>
      <span style={{ fontSize: 54, fontWeight: 700, color: C.text }}>{text}</span>
    </div>
  );
}

function GlassBullets({ content }: { content: BulletsContent }) {
  const frame = useCurrentFrame();
  const eHead = useEnter(0, 16);
  const eSub = useEnter(20, 16);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: C.bg,
        overflow: "hidden",
        color: C.text,
      }}
    >
      <Orb x={300} y={260} size={620} color={C.violet} drift={0} />
      <Orb x={1600} y={300} size={560} color={C.cyan} drift={0.3} />
      <Orb x={1400} y={900} size={520} color={C.pink} drift={0.6} />
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop,
          display: "flex",
          justifyContent: "space-between",
          fontFamily: "'Inter', 'Noto Sans JP', sans-serif",
          fontSize: 30,
          fontWeight: 500,
          color: C.muted,
          opacity: eHead,
        }}
      >
        <span>{chapterLabel(content.chapter, content.chapters)}</span>
        <span>{content.section}</span>
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side + 60,
          right: L.side + 60,
          top: L.panelTop + 10,
          display: "flex",
          flexDirection: "column",
          gap: 26,
        }}
      >
        <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 1.1, marginBottom: 12 }}>
          {content.titleLines[0]}
          <span
            style={{
              background: GRAD,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              WebkitTextFillColor: "transparent",
            }}
          >
            {content.titleLines[1]}
          </span>
        </div>
        {content.items.map((item, i) => (
          <GlassCard
            key={item.text}
            index={i}
            icon={item.icon}
            text={item.text}
            enterDelay={BULLET_ENTER[i] ?? 0}
            focus={focusAmount(frame, i as 0 | 1 | 2)}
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
          borderRadius: 32,
          background: "rgba(11,14,31,0.55)",
          border: "1px solid rgba(255,255,255,0.28)",
          opacity: eSub,
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{ fontSize: 50, fontWeight: 700, lineHeight: 1.5, color: C.text }}
          emStyle={{
            background: GRAD,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            WebkitTextFillColor: "transparent",
          }}
        />
      </div>
    </div>
  );
}

/** 切り替え: 暗い地の覆いと、斜めの光の筋が横切る */
function GlassCover({ cover }: { cover: number }) {
  if (cover <= 0) return null;
  const x = interpolate(cover, [0, 1], [-30, 0]);
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <div style={{ position: "absolute", inset: 0, background: C.bg, opacity: cover * 0.95 }} />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.3) 50%, transparent 60%)",
          transform: `translateX(${x}%)`,
          opacity: cover,
        }}
      />
    </div>
  );
}

export const video: MockVideo = {
  Bullets: GlassBullets,
  Cover: GlassCover,
};
