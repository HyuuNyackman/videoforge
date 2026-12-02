// パターン 12: グラスモーフィズム。色の玉がにじむ暗い地に、すりガラスの板。
// 板と字幕の帯は `backdrop-filter` を使う。GPU の無い描画では遅い (比べるための静止画では使う)。
import type { CSSProperties } from "react";
import { useCurrentFrame } from "remotion";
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
  bg: "#0b0e1f",
  violet: "#7b5cff",
  cyan: "#00d4ff",
  pink: "#ff6ad5",
  glass: "rgba(255,255,255,0.08)",
  edge: "rgba(255,255,255,0.28)",
  text: "#ffffff",
  dim: "#b7bdd8",
} as const;

const GRADIENT = `linear-gradient(90deg, ${C.cyan}, ${C.pink})`;
const BODY_FONT = '"Noto Sans JP", sans-serif';

/** 端が透明な円のグラデーション (ぼかしの代わり) */
function Orb({
  x,
  y,
  size,
  color,
  opacity = 1,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
  opacity?: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        borderRadius: "50%",
        background: `radial-gradient(circle, ${color} 0%, ${color}00 68%)`,
        opacity,
      }}
    />
  );
}

/** ガラスの面。板の形ごとに `style` で大きさ・位置を足す */
function Glass({
  style,
  tint = C.glass,
  children,
}: {
  style: CSSProperties;
  tint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        background: tint,
        backdropFilter: "blur(24px) saturate(140%)",
        border: `1px solid ${C.edge}`,
        boxShadow: "0 20px 60px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.55)",
        overflow: "hidden",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function GlassScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const L = LANDSCAPE;
  const panel = useEnter(2, 16);
  const sub = useEnter(12, 16);
  const drift = (phase: number, amp: number) => Math.sin((frame + phase) / 40) * amp;
  // 光の筋が、板の上を 120 フレームで 1 回、斜めに横切る
  const sweep = ((frame % 120) / 120) * 2200 - 500;

  return (
    <div style={{ position: "absolute", inset: 0, background: C.bg, overflow: "hidden" }}>
      {/* 色の玉 (ガラスの向こう) */}
      <Orb x={380 + drift(0, 30)} y={330 + drift(20, 24)} size={900} color={C.violet} />
      <Orb
        x={1500 + drift(60, 36)}
        y={300 + drift(10, 20)}
        size={800}
        color={C.cyan}
        opacity={0.85}
      />
      <Orb
        x={1500 + drift(30, 30)}
        y={880 + drift(50, 26)}
        size={820}
        color={C.pink}
        opacity={0.8}
      />
      <Orb
        x={260 + drift(80, 24)}
        y={900 + drift(40, 20)}
        size={560}
        color={C.cyan}
        opacity={0.55}
      />
      {/* ガラスの向こうに見せる、輪郭のある玉 (ぼかしの効きが分かるように) */}
      <div
        style={{
          position: "absolute",
          left: 1560,
          top: 520 + drift(20, 14),
          width: 210,
          height: 210,
          borderRadius: "50%",
          background: `linear-gradient(135deg, ${C.pink}, ${C.violet})`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 700,
          top: 640 + drift(70, 12),
          width: 130,
          height: 130,
          borderRadius: "50%",
          background: `linear-gradient(135deg, ${C.cyan}, ${C.violet})`,
        }}
      />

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
          <div
            style={{
              padding: "6px 24px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.12)",
              border: `1px solid ${C.edge}`,
              fontFamily: "Inter, sans-serif",
              fontWeight: 500,
              fontSize: 32,
              letterSpacing: 2,
              color: C.text,
            }}
          >
            {chapterLabel(content.chapter, content.chapters)}
          </div>
          <span style={{ fontFamily: BODY_FONT, fontWeight: 800, fontSize: 42, color: C.text }}>
            {content.section}
          </span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "6px 24px",
            borderRadius: 999,
            background: "rgba(255,255,255,0.12)",
            border: `1px solid ${C.edge}`,
            fontFamily: BODY_FONT,
            fontWeight: 700,
            fontSize: 30,
            color: C.dim,
          }}
        >
          <Icon name={content.tagIcon} size={32} color={C.dim} />
          {content.tag}
        </div>
      </div>

      {/* 題の板 */}
      <Glass
        tint="rgba(11,14,31,0.30)"
        style={{
          left: 96,
          right: 96,
          top: 190,
          height: 580,
          borderRadius: 32,
          transform: `translateY(${(1 - panel) * 40}px)`,
          opacity: Math.min(1, panel * 1.5),
        }}
      >
        {/* 光の筋 */}
        <div
          style={{
            position: "absolute",
            left: sweep,
            top: -200,
            width: 120,
            height: 1000,
            transform: "rotate(20deg)",
            background:
              "linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.14), rgba(255,255,255,0))",
          }}
        />
        {/* 丸いガラスのアイコン */}
        <div
          style={{
            position: "absolute",
            left: 70,
            top: 140,
            width: 300,
            height: 300,
            borderRadius: "50%",
            background: "rgba(255,255,255,0.10)",
            border: `1px solid ${C.edge}`,
            boxShadow: "inset 0 2px 0 rgba(255,255,255,0.5), 0 14px 40px rgba(0,0,0,0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={content.icon} size={170} color={C.text} strokeWidth={1.8} />
        </div>
        <div style={{ position: "absolute", left: 470, top: 90 }}>
          <div
            style={{
              fontFamily: "Inter, sans-serif",
              fontWeight: 500,
              fontSize: 32,
              letterSpacing: 4,
              color: C.dim,
            }}
          >
            {content.kicker}
          </div>
          <div
            style={{
              marginTop: 18,
              fontFamily: BODY_FONT,
              fontWeight: 800,
              fontSize: 122,
              lineHeight: 1.22,
              color: C.text,
              whiteSpace: "nowrap",
            }}
          >
            {content.titleLines[0]}
            <br />
            <span
              style={{
                background: GRADIENT,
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
      </Glass>

      {/* 字幕の帯 */}
      <Glass
        tint="rgba(11,14,31,0.55)"
        style={{
          left: 200,
          right: 200,
          top: L.subtitleTop + 6,
          height: L.subtitleBottom - L.subtitleTop - 22,
          borderRadius: 28,
          transform: `translateY(${(1 - sub) * 30}px)`,
          opacity: Math.min(1, sub * 1.5),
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
            fontWeight: 700,
            fontSize: 52,
            lineHeight: 1.45,
            color: C.text,
          }}
          emStyle={{
            background: GRADIENT,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            WebkitTextFillColor: "transparent",
            fontWeight: 800,
            textDecoration: "underline",
            textDecorationColor: C.cyan,
            textDecorationThickness: 4,
            textUnderlineOffset: 8,
          }}
        />
      </Glass>

      {/* 進み具合 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 8,
          display: "flex",
          gap: 6,
          padding: "0 6px",
        }}
      >
        {Array.from({ length: content.chapters }, (_, i) => (
          <div
            key={i}
            style={{
              flex: 1,
              background: "rgba(255,255,255,0.16)",
              borderRadius: 4,
              overflow: "hidden",
            }}
          >
            {i === content.chapter - 1 && (
              <div
                style={{
                  width: `${content.chapterProgress * 100}%`,
                  height: "100%",
                  background: GRADIENT,
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export const pattern: MockPattern = {
  id: "12-glass",
  name: "グラスモーフィズム",
  fonts: [{ family: "Inter", url: inter500, weight: "500" }],
  Scene: GlassScene,
};
