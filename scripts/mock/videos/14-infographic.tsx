// パターン 14: インフォグラフィックの動画。箇条書きは図記号の流れ (丸・矢印)。切り替えは紙の幕がめくれる。
import { useCurrentFrame } from "remotion";
import { Icon, LANDSCAPE, SubtitleText, chapterLabel, useEnter, type IconName } from "../common.js";
import type { BulletsContent } from "../video-content.js";
import { BULLET_ENTER, focusAmount } from "../video-timeline.js";
import type { MockVideo } from "../video.js";

const C = {
  paper: "#f6f7fb",
  ink: "#1b2a4a",
  muted: "#8a94a6",
  blue: "#2f6fed",
  orange: "#ff7a45",
  orangeText: "#c2410c",
  green: "#19b37d",
  line: "#d9deea",
};
const L = LANDSCAPE;
const SHADOW = "0 4px 16px rgba(27,42,74,0.08)";
const DOTS = `radial-gradient(${C.line} 2px, transparent 2px) 0 0 / 40px 40px`;
const NODE_COLORS = [C.blue, C.green, C.orange] as const;

/** 項目の図記号。丸の中に図記号、下に短いラベル。今の項目の丸は橙で塗る */
function Node({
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
  const e = useEnter(enterDelay, 18);
  const base = NODE_COLORS[index] ?? C.blue;
  const fill = focus > 0.5 ? C.orange : base;
  return (
    <div
      style={{
        width: 420,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 20,
        opacity: e,
        transform: `scale(${0.9 + 0.1 * e})`,
      }}
    >
      <div
        style={{
          width: 170,
          height: 170,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#ffffff",
          border: `6px solid ${fill}`,
          boxShadow: SHADOW,
        }}
      >
        <Icon name={icon} size={86} color={fill} strokeWidth={2} />
      </div>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <span
          style={{
            width: 48,
            height: 48,
            borderRadius: "50%",
            background: fill,
            color: "#ffffff",
            fontSize: 26,
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {index + 1}
        </span>
        <span style={{ fontSize: 38, fontWeight: 700, color: C.ink }}>{text}</span>
      </div>
    </div>
  );
}

/** 図記号の間の矢印。`grow` が 0〜1 の間で伸びる */
function Arrow({ grow }: { grow: number }) {
  return (
    <div style={{ width: 120, height: 6, marginTop: 82, position: "relative" }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          height: 6,
          width: `${grow * 100}%`,
          background: C.muted,
          borderRadius: 3,
        }}
      />
    </div>
  );
}

function InfographicBullets({ content }: { content: BulletsContent }) {
  const frame = useCurrentFrame();
  const eHead = useEnter(0, 20);
  const eSub = useEnter(20, 20);
  const eTitle = useEnter(4, 20);
  const focus = [0, 1, 2].map((i) => focusAmount(frame, i as 0 | 1 | 2));
  const grow = [0, 1].map((i) =>
    Math.min(1, Math.max(0, (frame - (BULLET_ENTER[i + 1] ?? 0)) / 12)),
  );
  return (
    <div
      style={{ position: "absolute", inset: 0, background: `${DOTS}, ${C.paper}`, color: C.ink }}
    >
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop,
          display: "flex",
          alignItems: "center",
          gap: 24,
          fontFamily: "'BIZ UDPGothic', 'Noto Sans JP', sans-serif",
          fontSize: 28,
          fontWeight: 700,
          color: C.muted,
          opacity: eHead,
        }}
      >
        <span>{chapterLabel(content.chapter, content.chapters)}</span>
        <span>{content.section}</span>
        <div style={{ display: "flex", gap: 10, marginLeft: 20 }}>
          {Array.from({ length: content.chapters }, (_, i) => (
            <span
              key={i}
              style={{
                width: 22,
                height: 22,
                borderRadius: "50%",
                background: i < content.chapter ? C.blue : C.line,
              }}
            />
          ))}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop + 20,
          fontSize: 96,
          fontWeight: 900,
          lineHeight: 1.1,
          opacity: eTitle,
        }}
      >
        {content.titleLines[0]}
        <span style={{ color: C.orange }}>{content.titleLines[1]}</span>
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 430,
          display: "flex",
          justifyContent: "center",
          alignItems: "flex-start",
        }}
      >
        {content.items.map((item, i) => (
          <div key={item.text} style={{ display: "flex", alignItems: "flex-start" }}>
            <Node
              index={i}
              icon={item.icon}
              text={item.text}
              enterDelay={BULLET_ENTER[i] ?? 0}
              focus={focus[i] ?? 0}
            />
            {i < 2 ? <Arrow grow={grow[i] ?? 0} /> : null}
          </div>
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
          paddingLeft: 56,
          background: "#ffffff",
          boxShadow: SHADOW,
          borderLeft: `10px solid ${C.orange}`,
          opacity: eSub,
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{ fontSize: 48, fontWeight: 700, lineHeight: 1.5, color: C.ink }}
          emStyle={{
            color: C.orangeText,
            textDecoration: `underline 6px ${C.orange}`,
            textUnderlineOffset: 8,
          }}
        />
      </div>
    </div>
  );
}

/** 切り替え: 紙の幕が左から入って覆い、同じ向きに抜ける */
function InfographicCover({ cover }: { cover: number }) {
  if (cover <= 0) return null;
  const x = -100 + 100 * cover;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: `${DOTS}, ${C.paper}`,
        transform: `translateX(${x}%)`,
        pointerEvents: "none",
      }}
    />
  );
}

export const video: MockVideo = {
  Bullets: InfographicBullets,
  Cover: InfographicCover,
};
