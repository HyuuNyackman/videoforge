// パターン 10: ポップ / メンフィス。明るい地、原色の幾何学の形、太い黒の線、ずらした影 (ぼかしなし)。
import { useCurrentFrame } from "remotion";
import delaGothic from "./fonts/delagothicone/DelaGothicOne-400.ttf";
import inter500 from "./fonts/inter/Inter-500.ttf";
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
  bg: "#fff4e0",
  ink: "#111111",
  coral: "#ff5a5f",
  yellow: "#ffd23f",
  teal: "#3ec1d3",
  purple: "#6c4bd8",
  white: "#ffffff",
} as const;

const TITLE_FONT = '"Dela Gothic One", "Noto Sans JP", sans-serif';
const BODY_FONT = '"Noto Sans JP", sans-serif';

/** 散らす形。`x`/`y` は左上、`spin` は 1 フレームあたりの回転の度数 */
function Shapes({ frame }: { frame: number }) {
  const bob = (phase: number, amp = 6) => Math.sin((frame + phase) / 9) * amp;
  return (
    <svg
      width={1920}
      height={1080}
      viewBox="0 0 1920 1080"
      style={{ position: "absolute", left: 0, top: 0 }}
    >
      <defs>
        <pattern id="pop-dots" width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="11" cy="11" r="4.5" fill={C.coral} />
        </pattern>
      </defs>
      {/* 点の柄の面 (左下と右上) */}
      <rect x="1500" y="150" width="330" height="220" fill="url(#pop-dots)" opacity="0.9" />
      <rect x="40" y="700" width="200" height="150" fill="url(#pop-dots)" opacity="0.9" />
      {/* 黄の円 */}
      <circle cx="1700" cy={620 + bob(0)} r="72" fill={C.yellow} stroke={C.ink} strokeWidth="6" />
      {/* 青緑の三角 */}
      <g transform={`translate(1700 ${790 + bob(20)}) rotate(${frame * 0.8})`}>
        <polygon
          points="0,-70 64,50 -64,50"
          fill={C.teal}
          stroke={C.ink}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>
      {/* 紫の円 (線だけ) */}
      <circle cx="700" cy={125 + bob(40)} r="30" fill="none" stroke={C.purple} strokeWidth="10" />
      {/* 珊瑚の三角 */}
      <g transform={`translate(1790 ${470 + bob(10)}) rotate(${-frame * 0.6 + 20})`}>
        <polygon
          points="0,-48 44,34 -44,34"
          fill={C.coral}
          stroke={C.ink}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>
      {/* 波線 */}
      <path
        d="M60 560 q 22 -34 44 0 t 44 0 t 44 0 t 44 0 t 44 0"
        fill="none"
        stroke={C.ink}
        strokeWidth="9"
        strokeLinecap="round"
        transform={`translate(${Math.sin(frame / 12) * 6} 0)`}
      />
      {/* ジグザグ */}
      <path
        d="M1180 120 l 30 -40 l 30 40 l 30 -40 l 30 40 l 30 -40 l 30 40"
        fill="none"
        stroke={C.purple}
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 紫の四角 */}
      <g transform={`translate(150 ${790 + bob(30)}) rotate(${frame * 0.5 + 15})`}>
        <rect
          x="-30"
          y="-30"
          width="60"
          height="60"
          fill={C.purple}
          stroke={C.ink}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>
      {/* 黄の半円 */}
      <g transform={`translate(70 ${400 + bob(50)})`}>
        <path
          d="M-50 30 a50 50 0 0 1 100 0 z"
          fill={C.yellow}
          stroke={C.ink}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>
      {/* 十字 */}
      <g transform={`translate(900 130) rotate(${frame * 1.2})`}>
        <path d="M-5 -26 h10 v21 h21 v10 h-21 v21 h-10 v-21 h-21 v-10 h21 z" fill={C.ink} />
      </g>
      <g transform={`translate(960 780) rotate(${-frame})`}>
        <path d="M-4 -20 h8 v16 h16 v8 h-16 v16 h-8 v-16 h-16 v-8 h16 z" fill={C.coral} />
      </g>
      {/* 小さな円 */}
      <circle cx="1330" cy="125" r="14" fill={C.teal} stroke={C.ink} strokeWidth="4" />
      <circle cx="1880" cy="760" r="16" fill={C.purple} />
    </svg>
  );
}

/** 黒の線の丸い札 */
function Pill({
  children,
  fill,
  rotate,
}: {
  children: React.ReactNode;
  fill: string;
  rotate: number;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "8px 26px",
        borderRadius: 999,
        border: `5px solid ${C.ink}`,
        background: fill,
        boxShadow: `5px 5px 0 ${C.ink}`,
        transform: `rotate(${rotate}deg)`,
        fontFamily: BODY_FONT,
        fontWeight: 800,
        fontSize: 34,
        color: C.ink,
      }}
    >
      {children}
    </div>
  );
}

function PopScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const L = LANDSCAPE;
  // 行き過ぎてから戻る spring (damping 9)
  const card = useEnter(4, 9);
  const sticker = useEnter(10, 7);
  const sub = useEnter(16, 10);
  const stickerScale = 0.15 + sticker * 0.85;
  const progress = content.chapterProgress;

  return (
    <div style={{ position: "absolute", inset: 0, background: C.bg, overflow: "hidden" }}>
      <Shapes frame={frame} />

      {/* 上の帯 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <Pill fill={C.yellow} rotate={-3}>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {chapterLabel(content.chapter, content.chapters)}
            </span>
          </Pill>
          <span style={{ fontFamily: BODY_FONT, fontWeight: 900, fontSize: 44, color: C.ink }}>
            {content.section}
          </span>
        </div>
        <Pill fill={C.white} rotate={2}>
          <Icon name={content.tagIcon} size={34} color={C.ink} strokeWidth={2.5} />
          {content.tag}
        </Pill>
      </div>

      {/* 題のカード */}
      <div
        style={{
          position: "absolute",
          left: 330,
          top: 215,
          width: 1330,
          height: 520,
          transform: `rotate(-3deg) scale(${0.6 + card * 0.4})`,
          opacity: Math.min(1, card * 2),
          background: C.white,
          border: `6px solid ${C.ink}`,
          borderRadius: 28,
          boxShadow: `12px 12px 0 ${C.ink}`,
          padding: "48px 70px 0 230px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            display: "inline-block",
            padding: "4px 20px",
            background: C.teal,
            border: `4px solid ${C.ink}`,
            borderRadius: 999,
            fontFamily: "Inter, sans-serif",
            fontWeight: 500,
            fontSize: 30,
            letterSpacing: 2,
            color: C.ink,
          }}
        >
          {content.kicker}
        </div>
        <div
          style={{
            marginTop: 20,
            fontFamily: TITLE_FONT,
            fontSize: 112,
            lineHeight: 1.18,
            color: C.ink,
            whiteSpace: "nowrap",
          }}
        >
          {content.titleLines[0]}
          <br />
          <span style={{ color: C.coral, textShadow: `5px 5px 0 ${C.ink}` }}>
            {content.titleLines[1]}
          </span>
        </div>
      </div>

      {/* ステッカー */}
      <div
        style={{
          position: "absolute",
          left: 120,
          top: 330,
          width: 330,
          height: 330,
          transform: `rotate(-8deg) scale(${stickerScale})`,
          borderRadius: "50%",
          background: C.yellow,
          border: `8px solid ${C.ink}`,
          boxShadow: `0 0 0 12px ${C.white}, 16px 16px 0 12px ${C.ink}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={content.icon} size={200} color={C.ink} strokeWidth={2.4} />
      </div>

      {/* 字幕 */}
      <div
        style={{
          position: "absolute",
          left: 250,
          right: 250,
          top: L.subtitleTop + 10,
          height: L.subtitleBottom - L.subtitleTop - 28,
          transform: `translateY(${(1 - sub) * 30}px)`,
          background: C.white,
          border: `4px solid ${C.ink}`,
          borderRadius: 20,
          boxShadow: `10px 10px 0 ${C.ink}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontFamily: BODY_FONT,
            fontWeight: 800,
            fontSize: 54,
            lineHeight: 1.45,
            color: C.ink,
          }}
          emStyle={{
            background: `linear-gradient(transparent 52%, ${C.yellow} 52%, ${C.yellow} 92%, transparent 92%)`,
            padding: "0 4px",
          }}
        />
      </div>

      {/* 進み具合 (黒の線の帯) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 24,
          borderTop: `5px solid ${C.ink}`,
          background: C.white,
        }}
      >
        <div style={{ display: "flex", height: "100%" }}>
          {Array.from({ length: content.chapters }, (_, i) => (
            <div
              key={i}
              style={{
                flex: 1,
                borderRight: i < content.chapters - 1 ? `4px solid ${C.ink}` : undefined,
                position: "relative",
              }}
            >
              {i === content.chapter - 1 && (
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${progress * 100}%`,
                    maxWidth: "100%",
                    background: C.coral,
                  }}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const pattern: MockPattern = {
  id: "10-pop",
  name: "ポップ / メンフィス",
  fonts: [
    { family: "Dela Gothic One", url: delaGothic, weight: "400" },
    { family: "Inter", url: inter500, weight: "500" },
  ],
  Scene: PopScene,
};
