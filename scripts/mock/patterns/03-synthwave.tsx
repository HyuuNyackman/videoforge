// パターン 3: シンセウェーブ。夕焼けの空、縞の太陽、遠景の山、遠近のグリッド、金属の文字。
// 文字は Noto Sans JP (題・字幕) と Orbitron (英字のラベル、OFL)。
import { AbsoluteFill, useCurrentFrame } from "remotion";
import orbitron700 from "./fonts/orbitron/Orbitron-700.ttf";
import {
  Icon,
  LANDSCAPE as L,
  SubtitleText,
  chapterLabel,
  useEnter,
  type HookContent,
} from "../common.js";
import type { MockPattern } from "../pattern.js";
import { alpha } from "../tokens.js";

const C = {
  base: "#120024",
  skyTop: "#2b0a4a",
  skyHorizon: "#ff2e88",
  sunTop: "#ffd23d",
  sunBottom: "#ff3d7f",
  grid: "#ff2ec4",
  cyan: "#00f0ff",
  em: "#ffd23d",
  text: "#fff2fb",
  muted: "#c9a3e6",
} as const;
const ORB = '"Orbitron", sans-serif';
const HORIZON = 700;

/** 山 (線だけの多角形)。左右の端に置く。自分で描いた形 */
function Mountains() {
  return (
    <svg
      width={L.width}
      height={140}
      viewBox="0 0 1920 140"
      style={{ position: "absolute", left: 0, top: HORIZON - 140 }}
    >
      <polygon
        points="0,140 0,70 120,40 230,86 340,20 470,100 560,140"
        fill={C.base}
        stroke={C.grid}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <polygon
        points="1360,140 1470,90 1580,110 1700,30 1810,80 1920,48 1920,140"
        fill={C.base}
        stroke={C.grid}
        strokeWidth={3}
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Background({ frame }: { frame: number }) {
  const cell = 90;
  const offset = (frame * 1.5) % cell;
  const sunR = 210;
  const sunCx = 1600;
  const sunCy = HORIZON - 130;
  // 縞: 太陽の下の半分に、下ほど太い隙間を開ける (mask)
  const stops: string[] = ["black 0%"];
  for (let i = 0; i < 5; i++) {
    const start = 46 + i * 9;
    const end = start + 1.5 + i * 1.3;
    stops.push(`black ${start}%`, `transparent ${start}%`, `transparent ${end}%`, `black ${end}%`);
  }
  const mask = `linear-gradient(to bottom, ${stops.join(", ")}, black 100%)`;
  return (
    <AbsoluteFill style={{ background: C.base, overflow: "hidden" }}>
      {/* 空 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: L.width,
          height: HORIZON,
          background: `linear-gradient(to bottom, ${C.skyTop} 0%, #7a1a6e 62%, ${C.skyHorizon} 100%)`,
        }}
      />
      {/* 太陽: 地平で切る */}
      <div
        style={{
          position: "absolute",
          left: sunCx - sunR,
          top: sunCy - sunR,
          width: sunR * 2,
          height: sunR * 2,
          borderRadius: "50%",
          background: `linear-gradient(to bottom, ${C.sunTop} 10%, ${C.sunBottom} 90%)`,
          WebkitMaskImage: mask,
          maskImage: mask,
          clipPath: `inset(0 0 ${sunR * 2 - (HORIZON - (sunCy - sunR))}px 0)`,
        }}
      />
      <Mountains />
      {/* 床 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: HORIZON,
          width: L.width,
          height: L.height - HORIZON,
          background: `linear-gradient(to bottom, #2a0a4a 0%, ${C.base} 100%)`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: -L.width * 0.6,
            width: L.width * 2.2,
            top: 0,
            height: L.height * 1.4,
            transformOrigin: "50% 0%",
            transform: "perspective(520px) rotateX(64deg)",
            backgroundImage: `linear-gradient(${alpha(C.grid, 0.85)} 3px, transparent 3px), linear-gradient(90deg, ${alpha(C.grid, 0.85)} 3px, transparent 3px)`,
            backgroundSize: `${cell}px ${cell}px`,
            backgroundPosition: `0 ${offset}px`,
            maskImage: "linear-gradient(to bottom, transparent 0%, black 30%)",
            WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 30%)",
          }}
        />
      </div>
      {/* 地平の線 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: HORIZON - 2,
          width: L.width,
          height: 4,
          background: C.cyan,
          boxShadow: `0 0 16px ${alpha(C.cyan, 0.9)}, 0 0 40px ${alpha(C.grid, 0.8)}`,
        }}
      />
    </AbsoluteFill>
  );
}

function SynthScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const t1 = useEnter(0);
  const t2 = useEnter(8);
  const icon = useEnter(4, 20);
  const label = chapterLabel(content.chapter, content.chapters);
  const chrome = `linear-gradient(to bottom, #ffffff 0%, #9ff5ff 40%, #c58cff 55%, #ffb0e8 100%)`;
  // 光の帯: 2 秒 (60 フレーム) に 1 回、題を横切る
  const sweep = ((frame % 60) / 60) * 160 - 30;
  return (
    <AbsoluteFill style={{ fontFamily: ORB }}>
      <Background frame={frame} />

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
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div
            style={{
              transform: "skewX(-12deg)",
              padding: "8px 22px",
              background: C.grid,
              color: "#fff",
              fontSize: 34,
              fontWeight: 700,
              letterSpacing: "0.1em",
              boxShadow: `0 0 20px ${alpha(C.grid, 0.7)}`,
            }}
          >
            {label}
          </div>
          <span
            style={{
              fontFamily: "inherit",
              fontSize: 40,
              fontWeight: 900,
              color: C.text,
              textShadow: `0 0 12px ${alpha(C.grid, 0.8)}`,
            }}
          >
            <span style={{ fontFamily: '"Noto Sans JP", sans-serif' }}>{content.section}</span>
          </span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "8px 22px",
            border: `2px solid ${C.cyan}`,
            color: C.cyan,
            fontSize: 28,
            fontWeight: 700,
            transform: "skewX(-12deg)",
            background: "rgba(18,0,36,0.7)",
          }}
        >
          <Icon name={content.tagIcon} size={30} color={C.cyan} />
          <span style={{ fontFamily: '"Noto Sans JP", sans-serif' }}>{content.tag}</span>
        </div>
      </div>

      {/* パネル */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop,
          height: L.panelBottom - L.panelTop - 60,
          display: "flex",
          alignItems: "center",
          gap: 72,
        }}
      >
        <div
          style={{
            width: 340,
            height: 340,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            border: `4px solid ${C.cyan}`,
            borderRadius: "50%",
            background: "rgba(18,0,36,0.55)",
            boxShadow: `0 0 28px ${alpha(C.cyan, 0.6)}, inset 0 0 24px ${alpha(C.cyan, 0.25)}`,
            transform: `scale(${icon})`,
          }}
        >
          <Icon name={content.icon} size={200} color={C.cyan} glow strokeWidth={1.8} />
        </div>
        <div style={{ transform: "skewX(-8deg)", transformOrigin: "left bottom" }}>
          <div
            style={{
              fontSize: 30,
              fontWeight: 700,
              letterSpacing: "0.18em",
              color: C.muted,
              textTransform: "uppercase",
              marginBottom: 14,
            }}
          >
            {content.kicker}
          </div>
          <div
            style={{
              fontFamily: '"Noto Sans JP", sans-serif',
              fontSize: 120,
              fontWeight: 900,
              lineHeight: 1.12,
              color: C.text,
              transform: `translateY(${(1 - t1) * 50}px)`,
              opacity: t1,
              filter: `drop-shadow(0 0 14px ${alpha(C.grid, 0.55)})`,
            }}
          >
            {content.titleLines[0]}
          </div>
          <div
            style={{
              position: "relative",
              display: "inline-block",
              fontFamily: '"Noto Sans JP", sans-serif',
              fontSize: 120,
              fontWeight: 900,
              lineHeight: 1.12,
              transform: `translateY(${(1 - t2) * 50}px)`,
              opacity: t2,
              filter: `drop-shadow(0 0 8px ${alpha(C.grid, 0.9)}) drop-shadow(0 0 26px ${alpha(C.grid, 0.6)})`,
            }}
          >
            <span
              aria-hidden
              style={{
                position: "absolute",
                inset: 0,
                color: "#1a0536",
                WebkitTextStroke: "14px #1a0536",
              }}
            >
              {content.titleLines[1]}
            </span>
            <span
              style={{
                position: "relative",
                backgroundImage: chrome,
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
                WebkitTextFillColor: "transparent",
              }}
            >
              {content.titleLines[1]}
            </span>
            {/* 光の帯 */}
            <span
              style={{
                position: "absolute",
                inset: 0,
                backgroundImage: `linear-gradient(100deg, transparent ${sweep - 8}%, rgba(255,255,255,0.55) ${sweep}%, transparent ${sweep + 8}%)`,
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
      </div>

      {/* 字幕 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.subtitleTop,
          height: L.subtitleBottom - L.subtitleTop - 28,
          background: "rgba(18, 0, 36, 0.82)",
          border: `2px solid ${alpha(C.grid, 0.8)}`,
          borderRadius: 6,
          boxShadow: `0 0 24px ${alpha(C.grid, 0.4)}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontFamily: '"Noto Sans JP", sans-serif',
            fontSize: 52,
            fontWeight: 800,
            lineHeight: 1.45,
            color: "#ffffff",
          }}
          emStyle={{
            color: C.em,
            textDecoration: "underline",
            textUnderlineOffset: 8,
            textDecorationThickness: 4,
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
          height: 14,
          display: "flex",
          gap: 6,
          padding: "0 6px",
          background: "rgba(18,0,36,0.8)",
        }}
      >
        {Array.from({ length: content.chapters }, (_, i) => {
          const fill =
            i < content.chapter - 1 ? 1 : i === content.chapter - 1 ? content.chapterProgress : 0;
          return (
            <div
              key={i}
              style={{ flex: 1, background: alpha(C.muted, 0.25), position: "relative" }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  width: `${fill * 100}%`,
                  background: `linear-gradient(90deg, ${C.cyan}, ${C.grid})`,
                  boxShadow: `0 0 12px ${alpha(C.cyan, 0.8)}`,
                }}
              />
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

export const pattern: MockPattern = {
  id: "03-synthwave",
  name: "シンセウェーブ",
  fonts: [{ family: "Orbitron", url: orbitron700, weight: "700" }],
  Scene: SynthScene,
};
