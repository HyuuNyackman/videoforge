// パターン 8: 黒板・手書きのノート。緑の黒板に、チョークの手書き。
// 質感 (板のむら・消した跡・粉の粒) は、背景に焼き込む。粉の粒は feTurbulence を 1 枚だけ使う
// (動かさないので、動画にするときは画像にして敷ける)。手書きの揺れは random(seed) で決める。
import { interpolate, random, useCurrentFrame } from "remotion";
import kleeOne600 from "./fonts/kleeone/KleeOne-600.ttf";
import yuseiMagic from "./fonts/yuseimagic/YuseiMagic-400.ttf";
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
  board: "#1f3b2d",
  boardLight: "#2a4a39",
  wood: "#6b4a2b",
  chalk: "#f4f1e8",
  yellow: "#ffe066",
  pink: "#ff9fb2",
  blue: "#8fd3ff",
  muted: "#a9bfae",
};
const HAND = "'Yusei Magic', 'Noto Sans JP', sans-serif";
const KLEE = "'Klee One', 'Noto Sans JP', sans-serif";
const L = LANDSCAPE;
const FRAME_W = 24;
const CHALK_SHADOW = "0 0 2px rgba(244,241,232,0.55)";

/** 0→1 の線の引き具合 */
function useDraw(start: number, len: number): number {
  const frame = useCurrentFrame();
  return interpolate(frame, [start, start + len], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** 手で引いたような線: 点を等間隔に置き、垂直方向に小さくずらす */
function wobbly(points: [number, number][], seed: string, amp = 2.2, step = 28): string {
  const out: string[] = [];
  let n = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[i + 1]!;
    const len = Math.hypot(x2 - x1, y2 - y1);
    const count = Math.max(2, Math.round(len / step));
    for (let j = 0; j <= count; j++) {
      if (i > 0 && j === 0) continue;
      const t = j / count;
      const nx = -(y2 - y1) / len;
      const ny = (x2 - x1) / len;
      const off = (random(`${seed}-${n++}`) - 0.5) * 2 * amp;
      out.push(
        `${out.length === 0 ? "M" : "L"}${(x1 + (x2 - x1) * t + nx * off).toFixed(1)} ${(y1 + (y2 - y1) * t + ny * off).toFixed(1)}`,
      );
    }
  }
  return out.join("");
}

/** 手で描いた楕円 (少し重ねて閉じる) */
function scribbleOval(cx: number, cy: number, rx: number, ry: number, seed: string): string {
  const pts: string[] = [];
  const steps = 40;
  for (let i = 0; i <= steps + 4; i++) {
    const a = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const grow = 1 + (i / steps) * 0.04; // 終わりが少し外へずれる
    const j = (random(`${seed}-${i}`) - 0.5) * 3;
    pts.push(
      `${i === 0 ? "M" : "L"}${(cx + Math.cos(a) * (rx * grow + j)).toFixed(1)} ${(cy + Math.sin(a) * (ry * grow + j)).toFixed(1)}`,
    );
  }
  return pts.join("");
}

function Chalk({
  d,
  p,
  color = C.chalk,
  width = 5,
  opacity = 0.92,
}: {
  d: string;
  p: number;
  color?: string;
  width?: number;
  opacity?: number;
}) {
  return (
    <path
      d={d}
      pathLength={1}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={1}
      strokeDashoffset={1 - p}
      opacity={opacity}
    />
  );
}

/** 板の質感: むら、消した跡、粉の粒、木の枠。動かない背景 */
function Board() {
  return (
    <>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: [
            `radial-gradient(ellipse 45% 40% at 22% 28%, ${C.boardLight} 0%, transparent 70%)`,
            `radial-gradient(ellipse 50% 45% at 78% 62%, ${C.boardLight} 0%, transparent 70%)`,
            `radial-gradient(ellipse 35% 30% at 55% 12%, rgba(42,74,57,0.7) 0%, transparent 70%)`,
            `radial-gradient(ellipse 60% 50% at 40% 95%, rgba(10,24,16,0.5) 0%, transparent 70%)`,
            C.board,
          ].join(", "),
        }}
      />
      {/* 消した跡: 淡い白の斜めの帯 */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: [
            "linear-gradient(112deg, transparent 18%, rgba(244,241,232,0.05) 24%, rgba(244,241,232,0.02) 34%, transparent 40%)",
            "linear-gradient(108deg, transparent 52%, rgba(244,241,232,0.045) 58%, rgba(244,241,232,0.02) 70%, transparent 76%)",
            "linear-gradient(115deg, transparent 80%, rgba(244,241,232,0.04) 86%, transparent 94%)",
          ].join(", "),
        }}
      />
      {/* 粉の粒 */}
      <svg width={L.width} height={L.height} style={{ position: "absolute", inset: 0 }}>
        <filter id="cb-dust" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="7" />
          <feColorMatrix
            type="matrix"
            values="0 0 0 0 0.96  0 0 0 0 0.95  0 0 0 0 0.91  0 0 0 16 -11.2"
          />
        </filter>
        <rect width={L.width} height={L.height} filter="url(#cb-dust)" opacity={0.22} />
      </svg>
      {/* 木の枠 */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          boxSizing: "border-box",
          border: `${FRAME_W}px solid ${C.wood}`,
          boxShadow: "inset 0 0 0 3px rgba(0,0,0,0.25), inset 0 6px 14px rgba(0,0,0,0.45)",
          background:
            "repeating-linear-gradient(90deg, transparent 0 7px, rgba(0,0,0,0.04) 7px 9px)",
          WebkitMask: `linear-gradient(#000 0 0) border-box`,
        }}
      />
    </>
  );
}

function ChalkText({ children, style }: { children: React.ReactNode; style: React.CSSProperties }) {
  return (
    <div style={{ fontFamily: HAND, color: C.chalk, textShadow: CHALK_SHADOW, ...style }}>
      {children}
    </div>
  );
}

/** 字が書かれていく: 左から右へ `clip-path` で見せる */
function writeOn(p: number): React.CSSProperties {
  return { clipPath: `inset(-10px ${(1 - p) * 100}% -10px 0)` };
}

function Header({ content }: { content: HookContent }) {
  const p = useDraw(2, 12);
  const pOval = useDraw(6, 14);
  return (
    <>
      <svg
        width={300}
        height={120}
        style={{ position: "absolute", left: 70, top: 42, overflow: "visible" }}
      >
        <Chalk d={scribbleOval(124, 60, 108, 40, "date")} p={pOval} width={4} />
      </svg>
      <ChalkText
        style={{
          position: "absolute",
          left: 96,
          top: 62,
          width: 196,
          textAlign: "center",
          fontSize: 54,
          ...writeOn(p),
        }}
      >
        {chapterLabel(content.chapter, content.chapters)}
      </ChalkText>
      <ChalkText
        style={{
          position: "absolute",
          left: 330,
          top: 70,
          fontSize: 48,
          color: C.blue,
          ...writeOn(useDraw(8, 14)),
        }}
      >
        {content.section}
      </ChalkText>
      <div
        style={{
          position: "absolute",
          right: 96,
          top: 62,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "6px 22px",
          border: `3px solid ${C.pink}`,
          borderRadius: 40,
          fontFamily: HAND,
          fontSize: 38,
          color: C.pink,
          textShadow: "0 0 2px rgba(255,159,178,0.5)",
          transform: "rotate(-1.5deg)",
          opacity: p,
        }}
      >
        <Icon name={content.tagIcon} size={36} color={C.pink} strokeWidth={2.2} />
        {content.tag}
      </div>
    </>
  );
}

function ChalkboardScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const eIcon = useEnter(3);
  const pArrow = useDraw(14, 12);
  const pUnder = useDraw(20, 20);
  const pCircle = useDraw(26, 14);
  const pKick = useDraw(6, 14);
  const pT1 = useDraw(8, 16);
  const pT2 = useDraw(14, 20);
  // 波線の下線: 2 行目の下
  const ux0 = 600;
  const ux1 = 1590;
  const uy = 650;
  const wave: [number, number][] = [];
  for (let x = ux0; x <= ux1; x += 22) wave.push([x, uy + Math.sin(((x - ux0) / 22) * 1.2) * 7]);
  const waveD = wobbly(wave, "wave", 1.2, 22);
  // 字幕の「間違い」の丸囲み。位置は字幕の文字の並びから決め打ち (2 行目の幅が 1 行目より長い)
  const em = { x: 1090, y: 892, rx: 86, ry: 40 };
  void frame;
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: C.board }}>
      <Board />
      <Header content={content} />

      {/* アイコン: チョークの線と、題を指す手描きの矢印 */}
      <div
        style={{
          position: "absolute",
          left: 150,
          top: 340,
          width: 300,
          height: 300,
          opacity: eIcon,
          transform: `scale(${0.9 + eIcon * 0.1}) rotate(-3deg)`,
        }}
      >
        <div style={{ filter: `drop-shadow(0 0 2px ${C.chalk}88)` }}>
          <Icon name={content.icon} size={300} color={C.chalk} strokeWidth={1.7} />
        </div>
      </div>
      <svg width={L.width} height={L.height} style={{ position: "absolute", inset: 0 }}>
        <Chalk
          d={wobbly(
            [
              [466, 500],
              [520, 486],
              [566, 490],
            ],
            "arrow",
            2,
          )}
          p={pArrow}
          width={5}
          color={C.pink}
        />
        <Chalk
          d={wobbly(
            [
              [540, 462],
              [568, 490],
              [538, 520],
            ],
            "head",
            1.2,
            14,
          )}
          p={pArrow}
          width={5}
          color={C.pink}
        />
        {/* 波線の下線 */}
        <Chalk d={waveD} p={pUnder} color={C.yellow} width={7} />
        {/* 字幕の強調の語の丸囲み */}
        <Chalk
          d={scribbleOval(em.x, em.y, em.rx, em.ry, "em")}
          p={pCircle}
          color={C.yellow}
          width={4}
        />
        {/* ちょっとした落書き: 星 */}
        <Chalk
          d={wobbly(
            [
              [1700, 250],
              [1716, 210],
              [1732, 250],
              [1690, 224],
              [1742, 224],
              [1700, 250],
            ],
            "star",
            1.2,
            20,
          )}
          p={pKick}
          color={C.yellow}
          width={4}
        />
        <Chalk
          d={wobbly(
            [
              [1790, 330],
              [1800, 305],
              [1810, 330],
              [1784, 314],
              [1816, 314],
              [1790, 330],
            ],
            "star2",
            1,
            14,
          )}
          p={pKick}
          color={C.pink}
          width={3.5}
        />
      </svg>

      {/* 題 */}
      <ChalkText
        style={{
          position: "absolute",
          left: 600,
          top: 238,
          fontSize: 38,
          letterSpacing: 3,
          color: C.blue,
          textShadow: "0 0 2px rgba(143,211,255,0.5)",
          ...writeOn(pKick),
        }}
      >
        {content.kicker}
      </ChalkText>
      <ChalkText
        style={{ position: "absolute", left: 600, top: 296, fontSize: 142, lineHeight: 1.16 }}
      >
        <div style={writeOn(pT1)}>{content.titleLines[0]}</div>
        <div
          style={{ ...writeOn(pT2), color: C.yellow, textShadow: "0 0 2px rgba(255,224,102,0.55)" }}
        >
          {content.titleLines[1]}
        </div>
      </ChalkText>

      {/* 字幕: 板の下の部分。少し暗い帯の上に白い文字 */}
      <div
        style={{
          position: "absolute",
          left: FRAME_W,
          right: FRAME_W,
          top: L.subtitleTop,
          height: L.subtitleBottom - L.subtitleTop,
          background: "rgba(0,0,0,0.25)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <SubtitleText
          text={content.subtitle}
          style={{
            fontFamily: KLEE,
            fontSize: 52,
            fontWeight: 600,
            lineHeight: 1.5,
            color: C.chalk,
            textAlign: "center",
            // 字幕は掛けない決まりのチョークのかすれの代わりに、細い縁で太さを足す (Klee One は 600 まで)
            WebkitTextStroke: "1.2px rgba(244,241,232,0.9)",
          }}
          emStyle={{ color: C.yellow, WebkitTextStroke: "1.2px rgba(255,224,102,0.9)" }}
        />
      </div>

      {/* 進み具合: チョークの短い線 6 本。今の章を黄で太く */}
      <svg width={L.width} height={60} style={{ position: "absolute", left: 0, top: 1030 }}>
        {Array.from({ length: content.chapters }, (_, i) => {
          const x0 = 120 + i * 290;
          const now = i + 1 === content.chapter;
          return (
            <Chalk
              key={i}
              d={wobbly(
                [
                  [x0, 30],
                  [x0 + 250, 30],
                ],
                `seg${i}`,
                1.6,
                40,
              )}
              p={1}
              color={now ? C.yellow : C.muted}
              width={now ? 7 : 4}
              opacity={now ? 0.95 : 0.55}
            />
          );
        })}
      </svg>
    </div>
  );
}

export const pattern: MockPattern = {
  id: "08-chalkboard",
  name: "黒板・手書きのノート",
  fonts: [
    { family: "Yusei Magic", url: yuseiMagic, weight: "400" },
    { family: "Klee One", url: kleeOne600, weight: "600" },
  ],
  Scene: ChalkboardScene,
};
