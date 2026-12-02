// パターン 14: インフォグラフィック。明るい紙に、図記号・矢印・番号で流れを図にする。
// `file-code` と `play` のアイコンの形は、Lucide (https://lucide.dev、ISC License) の
// lucide-static v0.460.0 から写した。著作権と許諾の文は ../icons.tsx の冒頭にある。
import type { ReactNode } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import bizUd700 from "./fonts/bizudpgothic/BIZUDPGothic-700.ttf";
import { Icon, LANDSCAPE, SubtitleText, useEnter, type HookContent } from "../common.js";
import type { MockPattern } from "../pattern.js";

const C = {
  bg: "#f6f7fb",
  text: "#1b2a4a",
  dim: "#8a94a6",
  blue: "#2f6fed",
  orange: "#ff7a45",
  /** 白の上の小さな文字用 (コントラスト比 4.5 以上) */
  orangeText: "#c2410c",
  green: "#19b37d",
  yellow: "#f5b700",
  red: "#e5484d",
  face: "#ffffff",
  line: "#d9deea",
} as const;

const TITLE_FONT = '"Noto Sans JP", sans-serif';
const LABEL_FONT = '"BIZ UDPGothic", "Noto Sans JP", sans-serif';
const SOFT_SHADOW = "0 4px 16px rgba(27,42,74,0.08)";

/** Lucide の file-code・play の形 */
function Glyph({ kind, size, color }: { kind: "fileCode" | "play"; size: number; color: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "fileCode" ? (
        <>
          <path d="M10 12.5 8 15l2 2.5" />
          <path d="m14 12.5 2 2.5-2 2.5" />
          <path d="M14 2v4a2 2 0 0 0 2 2h4" />
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
        </>
      ) : (
        <polygon points="6 3 20 12 6 21 6 3" />
      )}
    </svg>
  );
}

/** 流れ図の丸。`enter` は 0〜1 */
function Node({
  cx,
  cy,
  r,
  ring,
  enter,
  label,
  children,
}: {
  cx: number;
  cy: number;
  r: number;
  ring: string;
  enter: number;
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: cx - r,
        top: cy - r,
        width: r * 2,
        height: r * 2,
        transform: `scale(${0.4 + enter * 0.6})`,
        opacity: Math.min(1, enter * 2),
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: "50%",
          background: C.face,
          border: `8px solid ${ring}`,
          boxShadow: SOFT_SHADOW,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
      <div
        style={{
          position: "absolute",
          top: r * 2 + 20,
          left: -40,
          right: -40,
          textAlign: "center",
          fontFamily: LABEL_FONT,
          fontWeight: 700,
          fontSize: 38,
          color: C.text,
        }}
      >
        {label}
      </div>
    </div>
  );
}

/** のびる矢印。`grow` は 0〜1 */
function Arrow({
  x1,
  x2,
  y,
  grow,
  color,
}: {
  x1: number;
  x2: number;
  y: number;
  grow: number;
  color: string;
}) {
  const end = x1 + (x2 - x1) * grow;
  return (
    <svg
      width={1920}
      height={1080}
      viewBox="0 0 1920 1080"
      style={{ position: "absolute", left: 0, top: 0 }}
    >
      <line x1={x1} y1={y} x2={end} y2={y} stroke={color} strokeWidth={8} strokeLinecap="round" />
      {grow > 0.95 && (
        <polygon points={`${x2 + 8},${y} ${x2 - 20},${y - 18} ${x2 - 20},${y + 18}`} fill={color} />
      )}
    </svg>
  );
}

function InfographicScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const L = LANDSCAPE;
  const title = useEnter(2);
  const n1 = useEnter(6);
  const n2 = useEnter(12);
  const n3 = useEnter(18);
  const sub = useEnter(10);
  const grow = (from: number) =>
    interpolate(frame, [from, from + 10], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  // 間違いの印を 1 回だけ揺らす (36〜42 フレーム)
  const wobble =
    frame >= 30 && frame < 42 ? Math.sin((frame - 30) * 1.6) * 12 * (1 - (frame - 30) / 12) : 0;
  const cy = 480;
  const xs = [1085, 1410, 1740] as const;

  return (
    <div style={{ position: "absolute", inset: 0, background: C.bg, overflow: "hidden" }}>
      {/* 点の方眼 */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: "radial-gradient(circle, #dfe3ee 2px, transparent 2.5px)",
          backgroundSize: "40px 40px",
        }}
      />

      {/* 上の帯: 章の番号の段 */}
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
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {Array.from({ length: content.chapters }, (_, i) => {
              const now = i + 1 === content.chapter;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: "50%",
                      background: now ? C.blue : C.face,
                      border: `3px solid ${now ? C.blue : C.line}`,
                      color: now ? "#ffffff" : C.dim,
                      fontFamily: LABEL_FONT,
                      fontWeight: 700,
                      fontSize: 26,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxSizing: "border-box",
                    }}
                  >
                    {i + 1}
                  </div>
                  {i < content.chapters - 1 && (
                    <div style={{ width: 10, height: 3, background: C.line }} />
                  )}
                </div>
              );
            })}
          </div>
          <span style={{ fontFamily: TITLE_FONT, fontWeight: 900, fontSize: 44, color: C.text }}>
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
            background: C.face,
            border: `3px solid ${C.line}`,
            boxShadow: SOFT_SHADOW,
            fontFamily: LABEL_FONT,
            fontWeight: 700,
            fontSize: 32,
            color: C.text,
          }}
        >
          <Icon name={content.tagIcon} size={32} color={C.blue} />
          {content.tag}
        </div>
      </div>

      {/* 左: 題 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          top: 300,
          width: 800,
          transform: `translateX(${(1 - title) * -40}px)`,
          opacity: Math.min(1, title * 1.5),
        }}
      >
        <div
          style={{
            display: "inline-block",
            padding: "4px 20px",
            borderRadius: 8,
            background: C.blue,
            fontFamily: LABEL_FONT,
            fontWeight: 700,
            fontSize: 32,
            letterSpacing: 1,
            color: "#ffffff",
          }}
        >
          {content.kicker}
        </div>
        <div
          style={{
            marginTop: 26,
            fontFamily: TITLE_FONT,
            fontWeight: 900,
            fontSize: 108,
            lineHeight: 1.2,
            color: C.text,
            whiteSpace: "nowrap",
          }}
        >
          {content.titleLines[0]}
          <br />
          <span style={{ color: C.orange }}>{content.titleLines[1]}</span>
        </div>
        <div
          style={{ marginTop: 14, width: 190, height: 10, borderRadius: 5, background: C.orange }}
        />
      </div>

      {/* 右: 流れ図 */}
      <Arrow x1={xs[0] + 90} x2={xs[1] - 130} y={cy} grow={grow(20)} color={C.dim} />
      <Arrow x1={xs[1] + 130} x2={xs[2] - 90} y={cy} grow={grow(28)} color={C.dim} />
      <Node cx={xs[0]} cy={cy} r={75} ring={C.yellow} enter={n1} label="設定ファイル">
        <Glyph kind="fileCode" size={78} color={C.text} />
      </Node>
      <Node cx={xs[1]} cy={cy} r={110} ring={C.blue} enter={n2} label="Kumo">
        <Icon name={content.icon} size={118} color={C.blue} strokeWidth={2} />
      </Node>
      <Node cx={xs[2]} cy={cy} r={75} ring={C.green} enter={n3} label="実行">
        <Glyph kind="play" size={70} color={C.green} />
      </Node>
      {/* 間違いの印 (ファイルと Kumo の間) */}
      <div
        style={{
          position: "absolute",
          left: (xs[0] + xs[1]) / 2 - 36 - 10,
          top: cy - 120,
          width: 72,
          height: 72,
          borderRadius: "50%",
          background: C.red,
          color: "#ffffff",
          fontFamily: LABEL_FONT,
          fontWeight: 700,
          fontSize: 50,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: SOFT_SHADOW,
          border: "5px solid #ffffff",
          transform: `rotate(${wobble}deg) scale(${0.4 + n2 * 0.6})`,
        }}
      >
        !
      </div>

      {/* 字幕 */}
      <div
        style={{
          position: "absolute",
          left: 200,
          right: 200,
          top: L.subtitleTop + 6,
          height: L.subtitleBottom - L.subtitleTop - 22,
          transform: `translateY(${(1 - sub) * 24}px)`,
          background: C.face,
          borderRadius: 16,
          borderLeft: `14px solid ${C.orange}`,
          boxShadow: SOFT_SHADOW,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          boxSizing: "border-box",
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontFamily: LABEL_FONT,
            fontWeight: 700,
            fontSize: 52,
            lineHeight: 1.45,
            color: C.text,
          }}
          emStyle={{
            color: C.orangeText,
            textDecorationColor: C.orange,
            fontWeight: 900,
            textDecoration: "underline",
            textDecorationThickness: 6,
            textUnderlineOffset: 8,
          }}
        />
      </div>

      {/* 進み具合 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 10,
          display: "flex",
          gap: 4,
        }}
      >
        {Array.from({ length: content.chapters }, (_, i) => (
          <div key={i} style={{ flex: 1, background: C.line }}>
            {i === content.chapter - 1 && (
              <div
                style={{
                  width: `${content.chapterProgress * 100}%`,
                  height: "100%",
                  background: C.blue,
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
  id: "14-infographic",
  name: "インフォグラフィック",
  fonts: [{ family: "BIZ UDPGothic", url: bizUd700, weight: "700" }],
  Scene: InfographicScene,
};
