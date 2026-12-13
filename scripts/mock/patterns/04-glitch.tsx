// パターン 4: グリッチ・サイバーパンク。黄と黒の警告色、角を切った板、色ずれと横の裂け目。
// 文字は Noto Sans JP (題・字幕) と Chakra Petch (英字・番号、OFL)。グローは使わず、平らで硬い面にする。
// 乱れは random(seed) で決める (同じフレームは何度描いても同じ)。
import type { CSSProperties } from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import chakra600 from "./fonts/chakrapetch/ChakraPetch-600.ttf";
import chakra700 from "./fonts/chakrapetch/ChakraPetch-700.ttf";
import {
  Icon,
  LANDSCAPE as L,
  SubtitleText,
  chapterLabel,
  useEnter,
  type HookContent,
} from "../common.js";
import type { MockPattern } from "../pattern.js";

const C = {
  base: "#0b0b0f",
  yellow: "#fcee0a",
  cyan: "#00f0ff",
  red: "#ff003c",
  text: "#f2f2f2",
  muted: "#7a7a8c",
} as const;
const CHAKRA = '"Chakra Petch", sans-serif';
const JP = '"Noto Sans JP", sans-serif';
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 角を切った板 (右上と左下を切る) */
const cut = (n: number): string =>
  `polygon(0 0, calc(100% - ${n}px) 0, 100% ${n}px, 100% 100%, ${n}px 100%, 0 calc(100% - ${n}px))`;

/** 題の 2 行目: 赤と水色の色ずれと、横の裂け目。`hit` が 0 なら平らな 1 枚だけ */
function GlitchLine({ text, frame, hit }: { text: string; frame: number; hit: number }) {
  const base: CSSProperties = {
    fontFamily: JP,
    fontSize: 124,
    fontWeight: 900,
    lineHeight: 1.12,
    whiteSpace: "nowrap",
  };
  const shift = hit > 0 ? 4 + Math.round(random(`shift-${frame}`) * 2) : 0;
  // 裂け目の帯: 縦の位置 (%) と、横のずれ (px) を乱数で決める
  const tears =
    hit > 0
      ? [0, 1].map((i) => {
          const top = 8 + Math.round(random(`tear-top-${frame}-${i}`) * 30) + i * 36;
          const height = 8 + Math.round(random(`tear-h-${frame}-${i}`) * 8);
          const dx =
            (random(`tear-dx-${frame}-${i}`) > 0.5 ? 1 : -1) *
            (10 + Math.round(random(`tear-x-${frame}-${i}`) * 8));
          return { top, height, dx };
        })
      : [];
  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      {hit > 0 ? (
        <>
          <div
            aria-hidden
            style={{
              ...base,
              position: "absolute",
              left: -shift,
              top: 0,
              color: C.red,
              mixBlendMode: "normal",
            }}
          >
            {text}
          </div>
          <div
            aria-hidden
            style={{ ...base, position: "absolute", left: shift, top: 0, color: C.cyan }}
          >
            {text}
          </div>
        </>
      ) : null}
      <div style={{ ...base, position: "relative", color: C.yellow }}>{text}</div>
      {tears.map((t, i) => (
        <div
          key={i}
          aria-hidden
          style={{
            ...base,
            position: "absolute",
            left: t.dx,
            top: 0,
            color: C.yellow,
            clipPath: `inset(${t.top}% 0 ${100 - t.top - t.height}% 0)`,
          }}
        >
          {text}
        </div>
      ))}
    </div>
  );
}

function Barcode() {
  const bars = Array.from({ length: 28 }, (_, i) => 2 + Math.round(random(`bar-${i}`) * 6));
  return (
    <div style={{ display: "flex", alignItems: "stretch", gap: 3, height: 54 }}>
      {bars.map((w, i) => (
        <div key={i} style={{ width: w, background: C.muted }} />
      ))}
    </div>
  );
}

function GlitchScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const t1 = useEnter(0);
  const t2 = useEnter(8);
  const label = chapterLabel(content.chapter, content.chapters);
  // 強調の語が決まる瞬間 (41〜47 フレーム) にだけ、色ずれと裂け目を出す
  const hit = frame >= 41 && frame <= 47 ? 1 : 0;
  const slide = interpolate(frame, [0, 10], [40, 0], clamp);
  return (
    <AbsoluteFill style={{ background: C.base, fontFamily: CHAKRA, color: C.text }}>
      {/* 上の警告の縞 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: L.width,
          height: 18,
          backgroundImage: `repeating-linear-gradient(135deg, ${C.yellow} 0 22px, ${C.base} 22px 44px)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 18,
          width: 420,
          height: 6,
          background: C.yellow,
        }}
      />
      {/* 斜めの薄い線 */}
      <AbsoluteFill
        style={{
          backgroundImage:
            "repeating-linear-gradient(135deg, rgba(255,255,255,0.025) 0 2px, transparent 2px 28px)",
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
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div
            style={{
              clipPath: cut(14),
              background: C.yellow,
              color: "#000",
              fontSize: 40,
              fontWeight: 700,
              padding: "6px 30px",
              letterSpacing: "0.08em",
            }}
          >
            {label}
          </div>
          <span style={{ fontFamily: JP, fontSize: 40, fontWeight: 800 }}>{content.section}</span>
          <span style={{ fontSize: 22, fontWeight: 600, color: C.muted, letterSpacing: "0.12em" }}>
            SYS//KUMO.CHK
          </span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            clipPath: cut(10),
            border: "none",
            background: C.cyan,
            color: "#000",
            padding: "8px 26px",
            fontSize: 28,
            fontWeight: 700,
          }}
        >
          <Icon name={content.tagIcon} size={30} color="#000" strokeWidth={2.4} />
          <span style={{ fontFamily: JP, fontWeight: 800 }}>{content.tag}</span>
        </div>
      </div>

      {/* パネル */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop,
          height: L.panelBottom - L.panelTop,
          display: "flex",
          alignItems: "center",
          gap: 64,
        }}
      >
        <div
          style={{
            width: 340,
            height: 340,
            flexShrink: 0,
            clipPath: cut(56),
            background: C.yellow,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `translateX(${-slide}px)`,
          }}
        >
          <Icon name={content.icon} size={210} color="#0b0b0f" strokeWidth={2.2} />
        </div>
        <div>
          <div
            style={{
              fontSize: 30,
              fontWeight: 600,
              letterSpacing: "0.2em",
              color: C.cyan,
              textTransform: "uppercase",
              marginBottom: 12,
            }}
          >
            {content.kicker}
          </div>
          <div
            style={{
              fontFamily: JP,
              fontSize: 124,
              fontWeight: 900,
              lineHeight: 1.12,
              opacity: t1,
              transform: `translateX(${(1 - t1) * 60}px)`,
              whiteSpace: "nowrap",
            }}
          >
            {content.titleLines[0]}
          </div>
          <div style={{ opacity: t2, transform: `translateX(${(1 - t2) * 60}px)` }}>
            <GlitchLine text={content.titleLines[1]} frame={frame} hit={hit} />
          </div>
        </div>
      </div>

      {/* 右下の飾り */}
      <div
        style={{
          position: "absolute",
          right: L.side,
          top: L.panelBottom - 70,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 8,
        }}
      >
        <Barcode />
        <span style={{ fontSize: 20, fontWeight: 600, color: C.muted, letterSpacing: "0.2em" }}>
          KMO-0106 // CHK
        </span>
      </div>

      {/* 字幕 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.subtitleTop,
          height: L.subtitleBottom - L.subtitleTop - 32,
          clipPath: cut(26),
          background: "#000000",
          borderLeft: `14px solid ${C.yellow}`,
          display: "flex",
          alignItems: "center",
          padding: "0 56px",
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontFamily: JP,
            fontSize: 52,
            fontWeight: 800,
            lineHeight: 1.5,
            color: "#ffffff",
          }}
          emStyle={{ background: C.yellow, color: "#000", padding: "0 8px" }}
        />
      </div>

      {/* 進み具合 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          bottom: 14,
          height: 14,
          display: "flex",
          gap: 8,
        }}
      >
        {Array.from({ length: content.chapters }, (_, i) => {
          const fill =
            i < content.chapter - 1 ? 1 : i === content.chapter - 1 ? content.chapterProgress : 0;
          return (
            <div
              key={i}
              style={{
                flex: 1,
                background: "#26262e",
                transform: "skewX(-30deg)",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  width: `${fill * 100}%`,
                  background: C.yellow,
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
  id: "04-glitch",
  name: "グリッチ・サイバーパンク",
  fonts: [
    { family: "Chakra Petch", url: chakra600, weight: "600" },
    { family: "Chakra Petch", url: chakra700, weight: "700" },
  ],
  Scene: GlitchScene,
};
