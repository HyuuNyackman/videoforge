// パターン 6: キーノート風ミニマル。黒の地に大きな文字と 1 つの強調色。枠・光・影は使わない。
import inter600 from "./fonts/inter/Inter-600.ttf";
import {
  Icon,
  LANDSCAPE,
  SubtitleText,
  chapterLabel,
  useEnter,
  type HookContent,
} from "../common.js";
import type { MockPattern } from "../pattern.js";

const C = {
  accent: "#2997ff",
  violet: "#a259ff",
  text: "#f5f5f7",
  muted: "#86868b",
};
const LABEL_FONT = "'Inter', 'Noto Sans JP', sans-serif";
const L = LANDSCAPE;

/** 出方は、下から 20px と不透明度。1 度に 1 つずつ (遅らせる) */
function rise(e: number): { opacity: number; transform: string } {
  return { opacity: e, transform: `translateY(${(1 - e) * 20}px)` };
}

function Header({ content }: { content: HookContent }) {
  const e = useEnter(0);
  return (
    <div
      style={{
        position: "absolute",
        left: L.side,
        right: L.side,
        top: L.headerTop,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        fontFamily: LABEL_FONT,
        fontSize: 30,
        fontWeight: 600,
        color: C.muted,
        opacity: e,
      }}
    >
      <div style={{ display: "flex", gap: 24, alignItems: "baseline" }}>
        <span style={{ letterSpacing: 2 }}>{chapterLabel(content.chapter, content.chapters)}</span>
        <span style={{ fontFamily: "'Noto Sans JP', sans-serif", fontWeight: 500 }}>
          {content.section}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          fontFamily: "'Noto Sans JP', sans-serif",
        }}
      >
        <Icon name={content.tagIcon} size={28} color={C.muted} strokeWidth={1.8} />
        {content.tag}
      </div>
    </div>
  );
}

function KeynoteScene({ content }: { content: HookContent }) {
  const eIcon = useEnter(2, 20);
  const eKicker = useEnter(7, 20);
  const eT1 = useEnter(11, 20);
  const eT2 = useEnter(16, 20);
  const eSub = useEnter(22, 20);
  const gradId = "kn-icon";
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "radial-gradient(ellipse 60% 55% at 50% 42%, #0e1a2b 0%, #000000 100%)",
      }}
    >
      <Header content={content} />
      {/* 主のアイコン: グラデーションの塗り。Icon は単色なので、同じ形をマスクにして塗る */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 190,
          display: "flex",
          justifyContent: "center",
          ...rise(eIcon),
        }}
      >
        <div style={{ position: "relative", width: 112, height: 112 }}>
          <svg width={0} height={0} style={{ position: "absolute" }}>
            <defs>
              <linearGradient
                id={gradId}
                gradientUnits="userSpaceOnUse"
                x1="4"
                y1="3"
                x2="20"
                y2="21"
              >
                <stop offset="0" stopColor={C.accent} />
                <stop offset="1" stopColor={C.violet} />
              </linearGradient>
            </defs>
          </svg>
          <Icon name={content.icon} size={112} color={`url(#${gradId})`} strokeWidth={1.6} />
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 336,
          textAlign: "center",
          fontFamily: LABEL_FONT,
          fontSize: 30,
          fontWeight: 600,
          letterSpacing: 4,
          color: C.muted,
          ...rise(eKicker),
        }}
      >
        {content.kicker}
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 392,
          textAlign: "center",
          fontSize: 168,
          fontWeight: 900,
          lineHeight: 1.12,
          letterSpacing: -2,
          color: C.text,
        }}
      >
        <div style={rise(eT1)}>{content.titleLines[0]}</div>
        <div style={rise(eT2)}>
          <span
            style={{
              background: `linear-gradient(90deg, ${C.accent}, ${C.violet})`,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              WebkitTextFillColor: "transparent",
            }}
          >
            {content.titleLines[1]}
          </span>
        </div>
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
      {/* 進み具合: 細い 1 本の線 */}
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

export const pattern: MockPattern = {
  id: "06-keynote",
  name: "キーノート風ミニマル",
  fonts: [{ family: "Inter", url: inter600, weight: "600" }],
  Scene: KeynoteScene,
};
