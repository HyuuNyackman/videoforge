// パターン 5: ダークなホログラム / 設計図。紺の方眼紙に、細い線の図と半透明のホログラム。
// 盾の形は Lucide (ISC) の shield-alert を写し、線を引く動きのために path を直接使う (../icons.tsx と同じ形)。
import { interpolate, useCurrentFrame } from "remotion";
import shareTechMono from "./fonts/sharetechmono/ShareTechMono-400.ttf";
import {
  Icon,
  LANDSCAPE,
  SubtitleText,
  chapterLabel,
  useEnter,
  type HookContent,
} from "../common.js";
import type { MockPattern } from "../pattern.js";
import { alpha } from "../tokens.js";

const C = {
  base: "#06142b",
  grid: "#2f6fb3",
  holo: "#7fdbff",
  sub: "#a0ffe6",
  note: "#ffb36b",
  text: "#e6f4ff",
  muted: "#7fa3c8",
};
const MONO = "'Share Tech Mono', 'Noto Sans JP', monospace";
const L = LANDSCAPE;

/** 0→1 の線の引き具合。`start` フレームから `len` フレームで引く */
function useDraw(start: number, len: number): number {
  const frame = useCurrentFrame();
  return interpolate(frame, [start, start + len], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** 線を引く path。`pathLength=1` にそろえ、`dashoffset` で見せる量を決める */
function DrawPath({
  d,
  p,
  stroke,
  width = 1.5,
  fill = "none",
  dash,
}: {
  d: string;
  p: number;
  stroke: string;
  width?: number;
  fill?: string;
  dash?: string;
}) {
  // 点線は引く動きと両立しないので、点線のものは不透明度で出す
  if (dash !== undefined) {
    return (
      <path
        d={d}
        stroke={stroke}
        strokeWidth={width}
        fill={fill}
        strokeDasharray={dash}
        opacity={p}
      />
    );
  }
  return (
    <path
      d={d}
      pathLength={1}
      stroke={stroke}
      strokeWidth={width}
      fill={fill}
      strokeDasharray={1}
      strokeDashoffset={1 - p}
    />
  );
}

function Background() {
  return (
    <svg width={L.width} height={L.height} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <radialGradient id="bp-glow" cx="50%" cy="45%" r="70%">
          <stop offset="0" stopColor="#0b2347" />
          <stop offset="1" stopColor={C.base} />
        </radialGradient>
        <pattern id="bp-fine" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" fill="none" stroke={alpha(C.grid, 0.25)} strokeWidth="1" />
        </pattern>
        <pattern id="bp-bold" width="100" height="100" patternUnits="userSpaceOnUse">
          <path d="M100 0H0V100" fill="none" stroke={alpha(C.grid, 0.45)} strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect width={L.width} height={L.height} fill="url(#bp-glow)" />
      <rect width={L.width} height={L.height} fill="url(#bp-fine)" />
      <rect width={L.width} height={L.height} fill="url(#bp-bold)" />
    </svg>
  );
}

/** 図面の枠: 外枠、四隅の目盛り、右下の表題欄 */
function Frame() {
  const m = 28;
  const w = L.width - m * 2;
  const h = L.height - m * 2;
  const tick = (x: number, y: number, dx: number, dy: number) =>
    `M${x} ${y + dy * 28}V${y}H${x + dx * 28}`;
  return (
    <svg width={L.width} height={L.height} style={{ position: "absolute", inset: 0 }}>
      <rect
        x={m}
        y={m}
        width={w}
        height={h}
        fill="none"
        stroke={alpha(C.holo, 0.35)}
        strokeWidth={1}
      />
      <path
        d={[
          tick(m - 8, m - 8, 1, 1),
          tick(L.width - m + 8, m - 8, -1, 1),
          tick(m - 8, L.height - m + 8, 1, -1),
          tick(L.width - m + 8, L.height - m + 8, -1, -1),
        ].join("")}
        stroke={C.holo}
        strokeWidth={2}
        fill="none"
      />
    </svg>
  );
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
        alignItems: "center",
        justifyContent: "space-between",
        opacity: e,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div
          style={{
            fontFamily: MONO,
            fontSize: 34,
            color: C.base,
            background: C.holo,
            padding: "4px 16px",
            letterSpacing: 3,
          }}
        >
          {chapterLabel(content.chapter, content.chapters)}
        </div>
        <div style={{ fontSize: 40, fontWeight: 700, color: C.text, letterSpacing: 2 }}>
          {content.section}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          border: `1.5px solid ${alpha(C.holo, 0.7)}`,
          padding: "6px 16px",
          fontFamily: MONO,
          fontSize: 28,
          color: C.holo,
          letterSpacing: 2,
        }}
      >
        <Icon name={content.tagIcon} size={30} color={C.holo} strokeWidth={1.6} />
        {content.tag}
      </div>
    </div>
  );
}

/** 盾の線画: 補助線 (円・十字・点線の写し)、寸法の線、ホログラムの塗り */
function Drawing({ content }: { content: HookContent }) {
  const cx = 360;
  const cy = 485;
  const k = 15; // 24 の図を 360px にする
  const r = 215;
  const pCircle = useDraw(2, 22);
  const pShield = useDraw(6, 26);
  const pDim = useDraw(20, 16);
  const pInner = useDraw(14, 16);
  const frame = useCurrentFrame();
  const dim = Math.round(
    interpolate(frame, [20, 40], [0, 240], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
  );
  const shield =
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z";
  const e = useEnter(4);
  return (
    <svg
      width={760}
      height={640}
      viewBox="0 0 760 640"
      style={{ position: "absolute", left: 0, top: L.panelTop - 10, overflow: "visible" }}
      aria-label={content.tool}
    >
      <g transform={`translate(0 ${-(L.panelTop - 10)})`}>
        {/* 補助線: 外接円、十字、外側の同心円 */}
        <DrawPath
          d={`M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`}
          p={pCircle}
          stroke={alpha(C.holo, 0.55)}
          width={1.2}
        />
        <DrawPath
          d={`M${cx - r - 40} ${cy}H${cx + r + 40}M${cx} ${cy - r - 40}V${cy + r + 40}`}
          p={pCircle}
          stroke={alpha(C.holo, 0.3)}
          width={1}
          dash="10 6"
        />
        <circle
          cx={cx}
          cy={cy}
          r={r + 26}
          fill="none"
          stroke={alpha(C.holo, 0.3)}
          strokeWidth={1}
          strokeDasharray="4 8"
          opacity={pCircle}
        />
        {/* 点線の写し (ずらした盾) */}
        <g
          transform={`translate(${cx - 12 * k + 28} ${cy - 12 * k + 22}) scale(${k})`}
          opacity={pInner}
        >
          <path
            d={shield}
            fill="none"
            stroke={alpha(C.sub, 0.55)}
            strokeWidth={0.07}
            strokeDasharray="0.3 0.3"
          />
        </g>
        {/* ホログラム: 半透明の塗りと、淡いグロー (この 1 か所だけ) */}
        <g
          transform={`translate(${cx - 12 * k} ${cy - 12 * k}) scale(${k})`}
          style={{ filter: `drop-shadow(0 0 10px ${alpha(C.holo, 0.5)})`, opacity: e }}
        >
          <path d={shield} fill={alpha(C.holo, 0.1 * pShield)} stroke="none" />
          <DrawPath d={shield} p={pShield} stroke={C.holo} width={0.1} />
          <DrawPath d="M12 8v4" p={pShield} stroke={C.holo} width={0.1} />
          <circle cx={12} cy={16} r={0.55} fill={C.holo} opacity={pShield} />
        </g>
        {/* 寸法の線 (下): 両端に矢印と数字 */}
        <g opacity={pDim}>
          <path d={`M${cx - 130} ${cy + r + 62}H${cx + 130}`} stroke={C.sub} strokeWidth={1.2} />
          <path
            d={`M${cx - 130} ${cy + r + 62}l12 -6v12zM${cx + 130} ${cy + r + 62}l-12 -6v12z`}
            fill={C.sub}
          />
          <path
            d={`M${cx - 130} ${cy + r + 44}v36M${cx + 130} ${cy + r + 44}v36`}
            stroke={C.sub}
            strokeWidth={1}
          />
          <rect x={cx - 38} y={cy + r + 46} width={76} height={32} fill={C.base} />
          <text
            x={cx}
            y={cy + r + 71}
            textAnchor="middle"
            fontFamily={MONO}
            fontSize={26}
            fill={C.sub}
          >
            {dim}
          </text>
        </g>
      </g>
    </svg>
  );
}

function Title({ content }: { content: HookContent }) {
  const e1 = useEnter(6);
  const e2 = useEnter(11);
  const p = useDraw(12, 16);
  const x = 760;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: x,
          top: 250,
          fontFamily: MONO,
          fontSize: 34,
          letterSpacing: 6,
          color: C.muted,
          opacity: e1,
          textTransform: "uppercase",
        }}
      >
        {content.kicker}
      </div>
      <div
        style={{
          position: "absolute",
          left: x,
          top: 300,
          fontSize: 124,
          fontWeight: 700,
          lineHeight: 1.18,
          color: C.text,
          letterSpacing: 2,
        }}
      >
        <div style={{ opacity: e1, transform: `translateY(${(1 - e1) * 16}px)` }}>
          {content.titleLines[0]}
        </div>
        <div
          style={{
            opacity: e2,
            transform: `translateY(${(1 - e2) * 16}px)`,
            color: C.holo,
            textShadow: `0 0 18px ${alpha(C.holo, 0.35)}`,
          }}
        >
          {content.titleLines[1]}
        </div>
      </div>
      {/* 引き出し線と注記 */}
      <svg width={900} height={140} style={{ position: "absolute", left: x, top: 640 }}>
        <DrawPath d="M0 20H40L66 62H560" p={p} stroke={C.note} width={1.5} />
        <circle cx={0} cy={20} r={5} fill={C.note} opacity={p} />
        <text
          x={80}
          y={50}
          fontFamily={MONO}
          fontSize={30}
          fill={C.note}
          opacity={p}
          letterSpacing={2}
        >
          01 — 設定を検査
        </text>
      </svg>
    </>
  );
}

/** 走査の光の帯: 上から下へ 1 本通る (静止画では途中の位置) */
function ScanBand() {
  const frame = useCurrentFrame();
  const y = interpolate(frame, [30, 70], [L.panelTop, L.panelBottom], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div
      style={{
        position: "absolute",
        left: 120,
        top: y,
        width: 520,
        height: 3,
        background: `linear-gradient(90deg, transparent, ${alpha(C.holo, 0.8)}, transparent)`,
        opacity: frame < 30 ? 0 : 0.8,
      }}
    />
  );
}

function Caption({ content }: { content: HookContent }) {
  const e = useEnter(16);
  const top = L.subtitleTop + 4;
  const h = L.subtitleBottom - top - 8;
  const corner = (pos: Record<string, number>, bx: string, by: string) => (
    <div
      style={{
        position: "absolute",
        width: 22,
        height: 22,
        [by]: `3px solid ${C.holo}`,
        [bx]: `3px solid ${C.holo}`,
        ...pos,
      }}
    />
  );
  return (
    <div
      style={{
        position: "absolute",
        left: 180,
        right: 180,
        top,
        height: h,
        background: C.base,
        border: `1.5px solid ${alpha(C.holo, 0.6)}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: e,
      }}
    >
      {corner({ left: -6, top: -6 }, "borderLeft", "borderTop")}
      {corner({ right: -6, top: -6 }, "borderRight", "borderTop")}
      {corner({ left: -6, bottom: -6 }, "borderLeft", "borderBottom")}
      {corner({ right: -6, bottom: -6 }, "borderRight", "borderBottom")}
      <div
        style={{
          position: "absolute",
          left: 14,
          top: 6,
          fontFamily: MONO,
          fontSize: 20,
          color: C.muted,
          letterSpacing: 2,
        }}
      >
        NOTE
      </div>
      <SubtitleText
        text={content.subtitle}
        style={{
          fontSize: 52,
          fontWeight: 700,
          lineHeight: 1.5,
          color: C.text,
          textAlign: "center",
        }}
        emStyle={{
          color: C.note,
          textDecoration: "underline",
          textUnderlineOffset: 8,
          textDecorationThickness: 3,
        }}
      />
    </div>
  );
}

function TitleBar({ content }: { content: HookContent }) {
  // 右下の表題欄と、細い進み具合の目盛り
  const total = content.chapters;
  const segW = (1520 - 28) / total;
  return (
    <>
      <div
        style={{
          position: "absolute",
          right: 28,
          bottom: 28,
          padding: "2px 14px",
          fontFamily: MONO,
          fontSize: 20,
          color: C.muted,
          letterSpacing: 2,
          background: C.base,
          border: `1px solid ${alpha(C.holo, 0.35)}`,
        }}
      >
        FIG.01 KUMO / SCALE 1:1
      </div>
      <div style={{ position: "absolute", left: 28, bottom: 36, display: "flex" }}>
        {Array.from({ length: total }, (_, i) => {
          const fill =
            i + 1 < content.chapter ? 1 : i + 1 === content.chapter ? content.chapterProgress : 0;
          return (
            <div
              key={i}
              style={{
                width: segW - 6,
                height: 6,
                marginRight: 6,
                background: alpha(C.grid, 0.4),
                position: "relative",
              }}
            >
              <div style={{ width: `${fill * 100}%`, height: "100%", background: C.holo }} />
            </div>
          );
        })}
      </div>
    </>
  );
}

function BlueprintScene({ content }: { content: HookContent }) {
  return (
    <div style={{ position: "absolute", inset: 0, background: C.base, overflow: "hidden" }}>
      <Background />
      <Frame />
      <Header content={content} />
      <Drawing content={content} />
      <Title content={content} />
      <ScanBand />
      <Caption content={content} />
      <TitleBar content={content} />
    </div>
  );
}

export const pattern: MockPattern = {
  id: "05-blueprint",
  name: "ダークなホログラム / 設計図",
  fonts: [{ family: "Share Tech Mono", url: shareTechMono, weight: "400" }],
  Scene: BlueprintScene,
};
