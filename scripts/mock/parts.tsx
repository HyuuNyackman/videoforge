// モックの部品: 背景 (グリッド・走査線・周辺減光)、HUD の見出し、パネル、字幕、進み具合。
import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Img, useCurrentFrame } from "remotion";
import { FONT_FAMILY } from "../../src/render/remotion/style.js";
import { Icon, type IconName } from "./icons.js";
import { alpha, boxGlow, textGlow, type NeonTheme } from "./tokens.js";

/** 英字のラベル (章の番号など)。等幅のフォントを同梱するまでは、字間で代わりにする */
export const LABEL: CSSProperties = {
  fontFamily: FONT_FAMILY,
  fontWeight: 700,
  letterSpacing: "0.18em",
  textTransform: "uppercase",
};

/**
 * 背景。奥行きのある床のグリッド (遠近)、地平の光、走査線、周辺の減光。
 * `drift` が true なら、グリッドがゆっくり手前に流れる (動きのある背景)。
 * `bakedSrc` を渡すと、事前に描いた背景の画像を使う (描画を軽くする案の比較用)。
 */
export function NeonBackground({
  theme,
  width,
  height,
  drift = true,
  bakedSrc,
}: {
  theme: NeonTheme;
  width: number;
  height: number;
  drift?: boolean;
  bakedSrc?: string;
}) {
  const frame = useCurrentFrame();
  if (bakedSrc !== undefined) {
    return (
      <AbsoluteFill>
        <Img src={bakedSrc} style={{ width, height }} />
      </AbsoluteFill>
    );
  }
  const cell = 80;
  const offset = drift ? (frame * 1.2) % cell : 0;
  // 地平は、横では見出しの文字にかからない高さ (字幕の帯の少し上) に置く
  const horizon = height * (width > height ? 0.64 : 0.6);
  return (
    <AbsoluteFill style={{ background: theme.base, overflow: "hidden" }}>
      {/* 中央の明かり */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse 70% 55% at 50% 45%, ${theme.baseGlow} 0%, ${theme.base} 70%)`,
        }}
      />
      {/* 上の空のグリッド (薄い) */}
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${alpha(theme.primary, 0.06)} 1px, transparent 1px), linear-gradient(90deg, ${alpha(theme.primary, 0.06)} 1px, transparent 1px)`,
          backgroundSize: `${cell}px ${cell}px`,
          maskImage: "linear-gradient(to bottom, black 0%, transparent 60%)",
        }}
      />
      {/* 床のグリッド (遠近) */}
      <div
        style={{
          position: "absolute",
          left: -width * 0.5,
          width: width * 2,
          top: horizon,
          height: height * 1.2,
          transformOrigin: "50% 0%",
          transform: "perspective(600px) rotateX(62deg)",
          backgroundImage: `linear-gradient(${alpha(theme.primary, 0.5)} 2px, transparent 2px), linear-gradient(90deg, ${alpha(theme.primary, 0.5)} 2px, transparent 2px)`,
          backgroundSize: `${cell}px ${cell}px`,
          backgroundPosition: `0 ${offset}px`,
          maskImage: "linear-gradient(to bottom, transparent 0%, black 35%)",
        }}
      />
      {/* 地平の光 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: horizon - 3,
          height: 6,
          background: theme.primary,
          boxShadow: `0 0 30px 8px ${alpha(theme.primary, 0.55)}, 0 0 120px 30px ${alpha(theme.secondary, 0.25)}`,
          opacity: 0.7,
        }}
      />
      {/* 走査線 */}
      <AbsoluteFill
        style={{
          backgroundImage:
            "repeating-linear-gradient(to bottom, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 2px, transparent 2px, transparent 4px)",
        }}
      />
      {/* 周辺の減光 */}
      <AbsoluteFill
        style={{
          background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}

/** HUD の角 (パネルの四隅の括弧)。 */
function Corners({ color, size = 26 }: { color: string; size?: number }) {
  const base: CSSProperties = { position: "absolute", width: size, height: size };
  const line = `4px solid ${color}`;
  return (
    <>
      <div style={{ ...base, left: -8, top: -8, borderLeft: line, borderTop: line }} />
      <div style={{ ...base, right: -8, top: -8, borderRight: line, borderTop: line }} />
      <div style={{ ...base, left: -8, bottom: -8, borderLeft: line, borderBottom: line }} />
      <div style={{ ...base, right: -8, bottom: -8, borderRight: line, borderBottom: line }} />
    </>
  );
}

/** ガラスのパネル。細い光る枠と、四隅の括弧。`active` で光を強める。 */
export function NeonPanel({
  theme,
  children,
  active = false,
  color,
  style,
}: {
  theme: NeonTheme;
  children: ReactNode;
  active?: boolean;
  color?: string;
  style?: CSSProperties;
}) {
  const c = color ?? theme.primary;
  return (
    <div
      style={{
        position: "relative",
        background: theme.panel,
        border: `2px solid ${alpha(c, active ? 0.95 : 0.45)}`,
        borderRadius: 14,
        boxShadow: active ? boxGlow(c, 1.2) : boxGlow(c, 0.5),
        ...style,
      }}
    >
      {active ? <Corners color={c} /> : null}
      {children}
    </div>
  );
}

/** 画面の上の帯: 章の番号・見出し・題材の種類。 */
export function HudHeader({
  theme,
  index,
  total,
  heading,
  tag,
  tagIcon,
  scale = 1,
}: {
  theme: NeonTheme;
  index: number;
  total: number;
  heading: string;
  tag: string;
  tagIcon: IconName;
  scale?: number;
}) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 28 * scale }}>
      <div
        style={{
          ...LABEL,
          fontSize: 28 * scale,
          color: theme.base,
          background: theme.primary,
          padding: `${6 * scale}px ${16 * scale}px`,
          borderRadius: 6,
          boxShadow: `0 0 18px ${alpha(theme.primary, 0.7)}`,
        }}
      >
        {pad(index)}/{pad(total)}
      </div>
      <div
        style={{
          fontSize: 52 * scale,
          fontWeight: 800,
          color: theme.text,
          textShadow: textGlow(theme.primary, 0.5),
          flex: 1,
        }}
      >
        {heading}
      </div>
      <div
        style={{
          ...LABEL,
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontSize: 26 * scale,
          color: theme.secondary,
          border: `2px solid ${alpha(theme.secondary, 0.7)}`,
          padding: `${6 * scale}px ${16 * scale}px`,
          borderRadius: 999,
        }}
      >
        <Icon name={tagIcon} size={30 * scale} color={theme.secondary} />
        {tag}
      </div>
    </div>
  );
}

/**
 * 字幕。画面の下の帯 (パネルの領域と重ならない) に、暗い板を敷いて出す。
 * `[[...]]` で囲んだ語を強調色にする (台本の側で語を指す案)。
 */
export function SubtitleBand({
  theme,
  text,
  fontSize,
  style,
}: {
  theme: NeonTheme;
  text: string;
  fontSize: number;
  style?: CSSProperties;
}) {
  const parts = text.split(/(\[\[.+?\]\])/);
  return (
    <div
      style={{
        position: "absolute",
        display: "flex",
        justifyContent: "center",
        ...style,
      }}
    >
      <div
        style={{
          background: "rgba(2, 4, 12, 0.72)",
          borderTop: `2px solid ${alpha(theme.primary, 0.35)}`,
          borderRadius: 12,
          padding: `${fontSize * 0.28}px ${fontSize * 0.7}px`,
          fontSize,
          fontWeight: 700,
          lineHeight: 1.45,
          color: theme.text,
          textAlign: "center",
          textShadow: "0 2px 4px rgba(0,0,0,0.8)",
        }}
      >
        {parts.map((p, i) =>
          p.startsWith("[[") ? (
            <span key={i} style={{ color: theme.warn }}>
              {p.slice(2, -2)}
            </span>
          ) : (
            p.split("\n").map((row, j) => (
              <span key={`${i}-${j}`}>
                {j > 0 ? <br /> : null}
                {row}
              </span>
            ))
          ),
        )}
      </div>
    </div>
  );
}

/** 進み具合: 章ごとの区切りのある細い帯。今の章を光らせる。 */
export function ChapterProgress({
  theme,
  chapters,
  current,
  progressInCurrent,
}: {
  theme: NeonTheme;
  chapters: number;
  current: number;
  progressInCurrent: number;
}) {
  return (
    <div
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 10, display: "flex" }}
    >
      {Array.from({ length: chapters }, (_, i) => {
        const fill = i < current ? 1 : i === current ? progressInCurrent : 0;
        return (
          <div
            key={i}
            style={{
              flex: 1,
              marginRight: i === chapters - 1 ? 0 : 6,
              background: alpha(theme.primary, 0.18),
            }}
          >
            <div
              style={{
                width: `${fill * 100}%`,
                height: "100%",
                background: theme.primary,
                boxShadow: i === current ? `0 0 14px ${theme.primary}` : "none",
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

/** 文字の色ずれ (グリッチ)。赤と青の影を左右にずらす。場面の切り替えの数フレームだけに使う */
export function glitchShadow(amount: number): string {
  return `${-amount}px 0 rgba(255, 40, 120, 0.85), ${amount}px 0 rgba(0, 220, 255, 0.85)`;
}
