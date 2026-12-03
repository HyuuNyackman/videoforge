// パターン 6: キーノート風ミニマルの動画。箇条書きは大きな文字の行。強調は青、切り替えは黒いフェード。
import { useCurrentFrame } from "remotion";
import { Icon, LANDSCAPE, SubtitleText, chapterLabel, useEnter, type IconName } from "../common.js";
import type { BulletsContent } from "../video-content.js";
import { BULLET_ENTER, focusAmount } from "../video-timeline.js";
import type { MockVideo } from "../video.js";

const C = {
  accent: "#2997ff",
  violet: "#a259ff",
  text: "#f5f5f7",
  muted: "#86868b",
};
const LABEL_FONT = "'Inter', 'Noto Sans JP', sans-serif";
const L = LANDSCAPE;

/** 出方は、下から 20px と不透明度 */
function rise(e: number): { opacity: number; transform: string } {
  return { opacity: e, transform: `translateY(${(1 - e) * 20}px)` };
}

/** 項目の行。今の項目は青→紫のグラデーション、ほかは灰色 */
function KeynoteRow({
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
  const e = useEnter(enterDelay, 20);
  const gradient = `linear-gradient(90deg, ${C.accent}, ${C.violet})`;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 36, height: 130, ...rise(e) }}>
      <span
        style={{ fontFamily: LABEL_FONT, fontSize: 36, fontWeight: 600, color: C.muted, width: 60 }}
      >
        {String(index + 1).padStart(2, "0")}
      </span>
      <Icon name={icon} size={64} color={focus > 0.5 ? C.accent : C.muted} strokeWidth={1.6} />
      <span
        style={{
          fontSize: 80,
          fontWeight: 800,
          letterSpacing: -1,
          color: `rgba(245,245,247,${0.3 + 0.7 * focus})`,
          ...(focus > 0.5
            ? {
                background: gradient,
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
                WebkitTextFillColor: "transparent",
              }
            : {}),
        }}
      >
        {text}
      </span>
    </div>
  );
}

function KeynoteBullets({ content }: { content: BulletsContent }) {
  const frame = useCurrentFrame();
  const eHead = useEnter(0, 20);
  const eSub = useEnter(24, 20);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "radial-gradient(ellipse 60% 55% at 50% 42%, #0e1a2b 0%, #000000 100%)",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop,
          display: "flex",
          gap: 24,
          alignItems: "baseline",
          fontFamily: LABEL_FONT,
          fontSize: 30,
          fontWeight: 600,
          color: C.muted,
          opacity: eHead,
        }}
      >
        <span style={{ letterSpacing: 2 }}>{chapterLabel(content.chapter, content.chapters)}</span>
        <span style={{ fontFamily: "'Noto Sans JP', sans-serif", fontWeight: 500 }}>
          {content.section}
        </span>
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side + 40,
          top: L.panelTop + 20,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        {content.items.map((item, i) => (
          <KeynoteRow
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
          left: 0,
          right: 0,
          top: L.subtitleTop + 20,
          textAlign: "center",
          ...rise(eSub),
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontSize: 52,
            fontWeight: 700,
            lineHeight: 1.55,
            color: C.text,
            textShadow: "0 2px 8px rgba(0,0,0,0.6)",
          }}
          emStyle={{ color: C.accent }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          bottom: 30,
          height: 3,
          background: "rgba(134,134,139,0.3)",
          borderRadius: 2,
        }}
      >
        <div
          style={{
            width: `${(content.chapterProgress / content.chapters) * 100}%`,
            minWidth: 3,
            height: "100%",
            background: C.accent,
            borderRadius: 2,
          }}
        />
      </div>
    </div>
  );
}

/** 切り替え: 黒いフェード */
function KeynoteCover({ cover }: { cover: number }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "#000000",
        opacity: cover,
        pointerEvents: "none",
      }}
    />
  );
}

export const video: MockVideo = {
  Bullets: KeynoteBullets,
  Cover: KeynoteCover,
};
