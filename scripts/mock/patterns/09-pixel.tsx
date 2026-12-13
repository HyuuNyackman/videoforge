// パターン 9: 8bit レトロゲーム。8 色だけで、ドットの文字・ドット絵・会話の窓を描く。
// 文字は DotGothic16 (和文) と Press Start 2P (英数字)。どちらも OFL。ぼかし・グラデーションは使わない。
// 動きは 4 フレーム (8fps) ごとに段で変える。
import type { CSSProperties } from "react";
import { AbsoluteFill, random, useCurrentFrame } from "remotion";
import dot400 from "./fonts/dotgothic16/DotGothic16-400.ttf";
import press400 from "./fonts/pressstart2p/PressStart2P-400.ttf";
import { LANDSCAPE as L, SubtitleText, chapterLabel, type HookContent } from "../common.js";
import type { MockPattern } from "../pattern.js";

/** 使う 8 色 */
const P = {
  black: "#000000",
  white: "#fcfcfc",
  gray: "#7c7c7c",
  sky: "#3cbcfc",
  navy: "#0058f8",
  gold: "#f8b800",
  red: "#e40058",
  green: "#00a800",
} as const;
const DOT = '"DotGothic16", sans-serif';
const PRESS = '"Press Start 2P", monospace';
const SHADOW = (n: number): string => `${n}px ${n}px 0 ${P.black}`;

/** 盾 (16×16)。`#` 白の縁、`b` 紺の面、`!` 金のしるし。自分で描いた絵 */
const SHIELD = [
  "................",
  "..############..",
  ".##bbbbbbbbbb##.",
  ".#bbbbbbbbbbbb#.",
  ".#bbbbb!!bbbbb#.",
  ".#bbbbb!!bbbbb#.",
  ".#bbbbb!!bbbbb#.",
  ".#bbbbb!!bbbbb#.",
  ".#bbbbbbbbbbbb#.",
  ".#bbbbb!!bbbbb#.",
  ".##bbbbbbbbbb##.",
  "..#bbbbbbbbbb#..",
  "...#bbbbbbbb#...",
  "....#bbbbbb#....",
  ".....######.....",
  "................",
] as const;

/** 箱 (8×8)。題材の種類のタグに使う */
const BOX = [
  "########",
  "#......#",
  "#.####.#",
  "#.#..#.#",
  "#.#..#.#",
  "#.####.#",
  "#......#",
  "########",
] as const;

/** 文字の絵を、升ごとの rect で描く (にじまない) */
function Sprite({
  rows,
  cell,
  colors,
}: {
  rows: readonly string[];
  cell: number;
  colors: Record<string, string>;
}) {
  const w = rows[0]?.length ?? 0;
  return (
    <svg
      width={w * cell}
      height={rows.length * cell}
      shapeRendering="crispEdges"
      style={{ display: "block" }}
    >
      {rows.flatMap((row, y) =>
        Array.from(row).flatMap((ch, x) => {
          const fill = colors[ch];
          return fill === undefined
            ? []
            : [
                <rect
                  key={`${x}-${y}`}
                  x={x * cell}
                  y={y * cell}
                  width={cell}
                  height={cell}
                  fill={fill}
                />,
              ];
        }),
      )}
    </svg>
  );
}

function Sky() {
  const stars = Array.from({ length: 46 }, (_, i) => ({
    x: Math.floor(random(`sx-${i}`) * 240) * 8,
    y: Math.floor(random(`sy-${i}`) * 128) * 8,
    s: random(`ss-${i}`) > 0.7 ? 8 : 4,
    c: random(`sc-${i}`) > 0.5 ? P.white : P.sky,
  }));
  return (
    <AbsoluteFill style={{ background: P.navy }}>
      {stars.map((s, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: s.x,
            top: s.y,
            width: s.s,
            height: s.s,
            background: s.c,
          }}
        />
      ))}
    </AbsoluteFill>
  );
}

/** 地面: 8px の升。最上段は緑、下は黒と灰のブロック */
function Ground() {
  const cols = L.width / 8;
  const rows = 5;
  const top = L.height - rows * 8;
  return (
    <svg
      width={L.width}
      height={rows * 8}
      shapeRendering="crispEdges"
      style={{ position: "absolute", left: 0, top }}
    >
      {Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols }, (_, c) => {
          const fill = r === 0 ? P.green : (c + r) % 4 === 0 ? P.gray : P.black;
          return <rect key={`${r}-${c}`} x={c * 8} y={r * 8} width={8} height={8} fill={fill} />;
        }),
      )}
    </svg>
  );
}

function PixelScene({ content }: { content: HookContent }) {
  // 動きは 4 フレームごとの段
  const frame = Math.floor(useCurrentFrame() / 4) * 4;
  const label = chapterLabel(content.chapter, content.chapters);
  const caretOn = Math.floor(frame / 8) % 2 === 1;
  const kicker = content.kicker.replace("—", "-");
  const win: CSSProperties = {
    position: "absolute",
    left: L.side,
    right: L.side,
    top: L.subtitleTop,
    height: 196,
    background: P.black,
    border: `6px solid ${P.white}`,
    boxSizing: "border-box",
  };
  return (
    <AbsoluteFill style={{ fontFamily: DOT, fontWeight: 700, color: P.white }}>
      <Sky />
      <Ground />

      {/* 上の帯: STAGE と 6 つの升 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop - 4,
          display: "flex",
          alignItems: "center",
          gap: 32,
        }}
      >
        <span style={{ fontFamily: PRESS, fontWeight: 400, fontSize: 32, textShadow: SHADOW(4) }}>
          STAGE {label}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          {Array.from({ length: content.chapters }, (_, i) => (
            <div
              key={i}
              style={{
                width: 32,
                height: 32,
                boxSizing: "border-box",
                border: `4px solid ${P.black}`,
                background: i === content.chapter - 1 ? P.gold : P.navy,
                outline: `4px solid ${i === content.chapter - 1 ? P.white : P.sky}`,
                outlineOffset: -4,
              }}
            />
          ))}
        </div>
        <span style={{ fontSize: 48, textShadow: SHADOW(4) }}>{content.section}</span>
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: 16,
            background: P.black,
            border: `4px solid ${P.white}`,
            padding: "8px 24px",
            boxSizing: "border-box",
          }}
        >
          <Sprite rows={BOX} cell={4} colors={{ "#": P.gold }} />
          <span style={{ fontSize: 32 }}>{content.tag}</span>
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
            background: P.black,
            border: `8px solid ${P.white}`,
            padding: 24,
            flexShrink: 0,
            boxShadow: SHADOW(16),
          }}
        >
          <Sprite rows={SHIELD} cell={16} colors={{ "#": P.white, b: P.navy, "!": P.gold }} />
        </div>
        <div>
          <div
            style={{
              fontFamily: PRESS,
              fontWeight: 400,
              fontSize: 32,
              marginBottom: 24,
              textShadow: SHADOW(4),
            }}
          >
            {kicker}
          </div>
          <div
            style={{ fontSize: 96, lineHeight: 1.3, textShadow: SHADOW(8), whiteSpace: "nowrap" }}
          >
            {content.titleLines[0]}
          </div>
          <div
            style={{
              fontSize: 128,
              lineHeight: 1.2,
              color: P.gold,
              textShadow: SHADOW(8),
              whiteSpace: "nowrap",
            }}
          >
            {content.titleLines[1]}
          </div>
        </div>
      </div>

      {/* 会話の窓: 外 6px、内 2px の白の 2 重の枠 */}
      <div style={win}>
        <div
          style={{
            position: "absolute",
            inset: 6,
            border: `2px solid ${P.white}`,
            boxSizing: "border-box",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            padding: "0 48px",
            display: "flex",
            alignItems: "center",
          }}
        >
          <SubtitleText
            text={content.subtitle}
            style={{ fontFamily: DOT, fontSize: 48, lineHeight: 1.45, color: P.white }}
            emStyle={{
              color: P.gold,
              textDecoration: "underline",
              textDecorationThickness: 4,
              textUnderlineOffset: 8,
            }}
          />
        </div>
        <div
          style={{
            position: "absolute",
            right: 32,
            bottom: 18,
            fontSize: 32,
            color: P.white,
            opacity: caretOn ? 1 : 0,
          }}
        >
          ▼
        </div>
      </div>

      {/* 進み具合: 地面の上の 6 つの区切り */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.height - 40 - 24,
          height: 16,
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
                background: P.black,
                border: `4px solid ${P.white}`,
                boxSizing: "border-box",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${Math.max(fill > 0 ? 8 : 0, Math.round((fill * 100) / 4) * 4)}%`,
                  background: P.gold,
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
  id: "09-pixel",
  name: "8bit レトロゲーム",
  fonts: [
    { family: "DotGothic16", url: dot400, weight: "400" },
    { family: "Press Start 2P", url: press400, weight: "400" },
  ],
  Scene: PixelScene,
};
