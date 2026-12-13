// モックの場面。題材は架空 (設定ファイルを検査する CLI「Kumo」)。数字もすべて架空。
import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { FONT_FAMILY } from "../../src/render/remotion/style.js";
import { Icon, type IconName } from "./icons.js";
import {
  ChapterProgress,
  HudHeader,
  LABEL,
  NeonBackground,
  NeonPanel,
  SubtitleBand,
  glitchShadow,
} from "./parts.js";
import { NEON_THEMES, alpha, textGlow, type NeonTheme } from "./tokens.js";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const THEME = NEON_THEMES.cyan!;

/** 横の本編の配置 (1920×1080)。字幕の帯とパネルの領域を分ける */
export const L = {
  side: 96,
  headerTop: 52,
  panelTop: 170,
  panelBottom: 790,
  subtitleTop: 818,
  subtitleBottom: 1036,
} as const;

/** 入りの動き: spring で下から。`delay` はフレーム */
function useEnter(delay: number, damping = 14) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping, stiffness: 160, mass: 0.7 } });
}

/** 横の本編の枠: 背景・上の帯・字幕・進み具合 */
function LandscapeFrame({
  theme,
  index,
  heading,
  subtitle,
  children,
  bakedBackground,
  drift = true,
}: {
  theme: NeonTheme;
  index: number;
  heading: string;
  subtitle: string;
  children: React.ReactNode;
  bakedBackground?: string;
  drift?: boolean;
}) {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, color: theme.text }}>
      <NeonBackground
        theme={theme}
        width={1920}
        height={1080}
        drift={drift}
        {...(bakedBackground === undefined ? {} : { bakedSrc: bakedBackground })}
      />
      <div style={{ position: "absolute", left: L.side, right: L.side, top: L.headerTop }}>
        <HudHeader
          theme={theme}
          index={index}
          total={6}
          heading={heading}
          tag="架空の CLI"
          tagIcon="box"
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop,
          height: L.panelBottom - L.panelTop,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {children}
      </div>
      <SubtitleBand
        theme={theme}
        text={subtitle}
        fontSize={52}
        style={{
          left: L.side,
          right: L.side,
          top: L.subtitleTop,
          height: L.subtitleBottom - L.subtitleTop,
          alignItems: "center",
        }}
      />
      <ChapterProgress
        theme={theme}
        chapters={6}
        current={index - 1}
        progressInCurrent={Math.min(1, frame / 300)}
      />
    </AbsoluteFill>
  );
}

// --- 場面 1: 冒頭のつかみ (キネティック タイポグラフィ) ---------------------------

export function HookScene({ theme = THEME }: { theme?: NeonTheme }) {
  const frame = useCurrentFrame();
  const w1 = useEnter(0);
  const w2 = useEnter(8);
  const ring = useEnter(4, 20);
  // 入りの 6 フレームだけ色ずれ
  const glitch = interpolate(frame, [8, 14], [10, 0], clamp);
  const pulse = 0.85 + 0.15 * Math.sin(frame / 8);
  return (
    <LandscapeFrame
      theme={theme}
      index={1}
      heading="今日の題材"
      subtitle={"設定ファイルの[[間違い]]を、\n実行する前に見つけてくれる道具です。"}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 80 }}>
        <div
          style={{
            width: 380,
            height: 380,
            flexShrink: 0,
            borderRadius: "50%",
            border: `4px solid ${alpha(theme.secondary, 0.9)}`,
            boxShadow: `0 0 40px ${alpha(theme.secondary, 0.6 * pulse)}, inset 0 0 40px ${alpha(theme.secondary, 0.35)}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${ring}) rotate(${(1 - ring) * -40}deg)`,
          }}
        >
          <Icon name="shieldAlert" size={220} color={theme.secondary} glow strokeWidth={1.6} />
        </div>
        <div>
          <div style={{ ...LABEL, fontSize: 30, color: theme.muted, marginBottom: 18 }}>
            Today&apos;s tool — Kumo
          </div>
          <div
            style={{
              fontSize: 120,
              fontWeight: 900,
              lineHeight: 1.1,
              transform: `translateY(${(1 - w1) * 60}px)`,
              opacity: w1,
            }}
          >
            設定ミスを
          </div>
          <div
            style={{
              fontSize: 150,
              fontWeight: 900,
              lineHeight: 1.15,
              color: theme.primary,
              textShadow: `${textGlow(theme.primary, 1.1)}${glitch > 0.5 ? `, ${glitchShadow(glitch)}` : ""}`,
              transform: `scale(${0.7 + 0.3 * w2})`,
              transformOrigin: "left center",
              opacity: Math.min(1, w2 * 1.5),
            }}
          >
            実行前に止める
          </div>
        </div>
      </div>
    </LandscapeFrame>
  );
}

// --- 場面 2: 箇条書き (1 セリフごとに 1 項目を出し、今の項目を光らせる) -------------

const BULLETS: { icon: IconName; text: string; note: string }[] = [
  { icon: "zap", text: "1 ファイルの検査は 10 ミリ秒前後", note: "速い" },
  { icon: "gauge", text: "規則は小さな定義ファイルに書く", note: "簡単" },
  { icon: "download", text: "単体のバイナリで入る", note: "軽い" },
];
/** 1 項目の長さ (フレーム)。本番では、セリフの長さで決める */
const LINE_FRAMES = 100;

export function BulletsScene({
  theme = THEME,
  bakedBackground,
  drift = true,
}: {
  theme?: NeonTheme;
  bakedBackground?: string;
  drift?: boolean;
}) {
  const frame = useCurrentFrame();
  const active = Math.min(BULLETS.length - 1, Math.floor(frame / LINE_FRAMES));
  return (
    <LandscapeFrame
      theme={theme}
      index={3}
      heading="注目される理由"
      subtitle={"規則は、設定の隣に置いた[[小さな定義ファイル]]に\n書くだけです。"}
      {...(bakedBackground === undefined ? {} : { bakedBackground })}
      drift={drift}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
        {BULLETS.map((b, i) => (
          <BulletRow key={b.text} theme={theme} item={b} index={i} active={active} />
        ))}
      </div>
    </LandscapeFrame>
  );
}

function BulletRow({
  theme,
  item,
  index,
  active,
}: {
  theme: NeonTheme;
  item: (typeof BULLETS)[number];
  index: number;
  active: number;
}) {
  const frame = useCurrentFrame();
  const enter = useEnter(index * LINE_FRAMES);
  const glitch = interpolate(frame - index * LINE_FRAMES, [0, 6], [8, 0], clamp);
  if (index > active) {
    // まだ出ていない項目は、枠だけを薄く見せる (この先に何があるかの予告)
    return (
      <div
        style={{
          height: 150,
          border: `2px dashed ${alpha(theme.primary, 0.25)}`,
          borderRadius: 14,
          display: "flex",
          alignItems: "center",
          paddingLeft: 40,
          ...LABEL,
          fontSize: 28,
          color: alpha(theme.muted, 0.6),
        }}
      >
        next —
      </div>
    );
  }
  const isActive = index === active;
  const done = index < active;
  const style: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 40,
    height: 150,
    padding: "0 44px",
    opacity: done ? 0.55 : 1,
    transform: `translateX(${(1 - enter) * -80}px) scale(${isActive ? 1.02 : 1})`,
  };
  return (
    <NeonPanel theme={theme} active={isActive} style={style}>
      <div
        style={{
          width: 96,
          height: 96,
          borderRadius: 16,
          background: alpha(theme.primary, isActive ? 0.16 : 0.08),
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={item.icon} size={64} color={theme.primary} glow={isActive} />
      </div>
      <div
        style={{
          flex: 1,
          fontSize: 56,
          fontWeight: 800,
          textShadow: glitch > 0.5 ? glitchShadow(glitch) : "none",
        }}
      >
        {item.text}
      </div>
      <div
        style={{
          fontSize: 40,
          fontWeight: 900,
          color: isActive ? theme.warn : theme.muted,
          textShadow: isActive ? textGlow(theme.warn, 0.6) : "none",
        }}
      >
        {item.note}
      </div>
    </NeonPanel>
  );
}

// --- 場面 3: 数字と比べる図 ------------------------------------------------------

export function StatScene({ theme = THEME }: { theme?: NeonTheme }) {
  const frame = useCurrentFrame();
  const count = Math.round(interpolate(frame, [0, 30], [0, 9], clamp));
  const bar = useEnter(20, 20);
  const bars = [
    { label: "手作業で確認", value: 4.0, color: theme.secondary },
    { label: "Kumo で検査", value: 0.3, color: theme.primary },
  ];
  return (
    <LandscapeFrame
      theme={theme}
      index={4}
      heading="数字で見る"
      subtitle={"確認にかかる時間は、[[およそ 13 分の 1]] になります。"}
    >
      <div style={{ display: "flex", gap: 60, alignItems: "stretch" }}>
        <NeonPanel
          theme={theme}
          active
          color={theme.warn}
          style={{
            width: 620,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 40,
          }}
        >
          <div style={{ ...LABEL, fontSize: 28, color: theme.muted }}>実行前に見つかる誤り</div>
          <div
            style={{
              fontSize: 260,
              fontWeight: 900,
              lineHeight: 1,
              color: theme.warn,
              textShadow: textGlow(theme.warn, 1.2),
              margin: "20px 0",
            }}
          >
            {count}
            <span style={{ fontSize: 140 }}>割</span>
          </div>
          <div style={{ fontSize: 28, color: theme.muted }}>(モックの架空の値)</div>
        </NeonPanel>
        <NeonPanel
          theme={theme}
          style={{
            flex: 1,
            padding: "50px 60px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 56,
          }}
        >
          <div style={{ ...LABEL, fontSize: 28, color: theme.muted }}>1 件の確認にかかる時間</div>
          {bars.map((b) => (
            <div key={b.label}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 44,
                  fontWeight: 800,
                  marginBottom: 14,
                }}
              >
                <span>{b.label}</span>
                <span style={{ color: b.color, textShadow: textGlow(b.color, 0.6) }}>
                  {b.value.toFixed(1)} 分
                </span>
              </div>
              <div style={{ height: 40, background: alpha(b.color, 0.12), borderRadius: 6 }}>
                <div
                  style={{
                    height: "100%",
                    width: `${(b.value / 4) * 100 * bar}%`,
                    minWidth: 12,
                    background: `linear-gradient(90deg, ${alpha(b.color, 0.6)}, ${b.color})`,
                    borderRadius: 6,
                    boxShadow: `0 0 20px ${alpha(b.color, 0.7)}`,
                  }}
                />
              </div>
            </div>
          ))}
        </NeonPanel>
      </div>
    </LandscapeFrame>
  );
}

// --- Shorts (1080×1920) ----------------------------------------------------------

/** Shorts の配置。下の約 400px と右の約 140px は、YouTube の画面の部品 (題・ボタン) に重なる */
export const P = {
  side: 64,
  safeRight: 150,
  hookTop: 210,
  panelTop: 640,
  panelBottom: 1230,
  subtitleTop: 1260,
  subtitleBottom: 1480,
} as const;

export function ShortsScene({ theme = THEME }: { theme?: NeonTheme }) {
  const frame = useCurrentFrame();
  const count = Math.round(interpolate(frame, [0, 30], [0, 9], clamp));
  const enter = useEnter(0);
  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, color: theme.text }}>
      <NeonBackground theme={theme} width={1080} height={1920} />
      <div style={{ position: "absolute", left: P.side, right: P.safeRight, top: P.hookTop }}>
        <div style={{ ...LABEL, fontSize: 30, color: theme.secondary, marginBottom: 16 }}>
          架空の CLI — Kumo
        </div>
        <div style={{ fontSize: 108, fontWeight: 900, lineHeight: 1.12 }}>設定ミス、</div>
        <div
          style={{
            fontSize: 124,
            fontWeight: 900,
            lineHeight: 1.12,
            color: theme.primary,
            textShadow: textGlow(theme.primary, 1.1),
          }}
        >
          実行前に
          <br />
          止める
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: P.side,
          right: P.side,
          top: P.panelTop,
          height: P.panelBottom - P.panelTop,
          display: "flex",
          alignItems: "center",
        }}
      >
        <NeonPanel
          theme={theme}
          active
          color={theme.warn}
          style={{
            width: "100%",
            padding: "56px 40px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 48,
            transform: `scale(${0.9 + 0.1 * enter})`,
          }}
        >
          <Icon name="shieldAlert" size={200} color={theme.secondary} glow strokeWidth={1.6} />
          <div>
            <div style={{ fontSize: 34, color: theme.muted, fontWeight: 700 }}>
              実行前に見つかる誤り
            </div>
            <div
              style={{
                fontSize: 220,
                fontWeight: 900,
                lineHeight: 1,
                color: theme.warn,
                textShadow: textGlow(theme.warn, 1.2),
              }}
            >
              {count}
              <span style={{ fontSize: 120 }}>割</span>
            </div>
            <div style={{ fontSize: 26, color: theme.muted }}>(モックの架空の値)</div>
          </div>
        </NeonPanel>
      </div>
      <SubtitleBand
        theme={theme}
        text={"規則に合わない設定を、\n[[動かす前に]]教えてくれます。"}
        fontSize={56}
        style={{
          left: P.side,
          right: P.side,
          top: P.subtitleTop,
          height: P.subtitleBottom - P.subtitleTop,
          alignItems: "center",
        }}
      />
    </AbsoluteFill>
  );
}

// --- サムネイル (1280×720) -------------------------------------------------------

/** 型 A: 大きな語 2 行 + 大きなアイコン */
export function ThumbIcon({ theme = THEME }: { theme?: NeonTheme }) {
  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, color: theme.text }}>
      <NeonBackground theme={theme} width={1280} height={720} drift={false} />
      <div
        style={{
          position: "absolute",
          left: 56,
          top: 48,
          ...LABEL,
          fontSize: 34,
          color: theme.base,
          background: theme.warn,
          padding: "6px 22px",
          borderRadius: 8,
          boxShadow: `0 0 24px ${alpha(theme.warn, 0.7)}`,
        }}
      >
        注目の CLI
      </div>
      <div style={{ position: "absolute", left: 56, top: 170 }}>
        <div
          style={{
            fontSize: 168,
            fontWeight: 900,
            lineHeight: 1.05,
            WebkitTextStroke: `6px ${theme.base}`,
            paintOrder: "stroke fill",
          }}
        >
          設定ミス
        </div>
        <div
          style={{
            fontSize: 190,
            fontWeight: 900,
            lineHeight: 1.05,
            color: theme.primary,
            textShadow: textGlow(theme.primary, 1.4),
          }}
        >
          即バレ
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 50,
          top: 150,
          width: 420,
          height: 420,
          borderRadius: "50%",
          border: `6px solid ${theme.secondary}`,
          boxShadow: `0 0 60px ${alpha(theme.secondary, 0.7)}, inset 0 0 60px ${alpha(theme.secondary, 0.4)}`,
          background: alpha(theme.base, 0.6),
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="shieldAlert" size={260} color={theme.secondary} glow strokeWidth={1.8} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 60,
          bottom: 40,
          fontSize: 34,
          fontWeight: 800,
          color: theme.muted,
        }}
      >
        Kumo (架空)
      </div>
    </AbsoluteFill>
  );
}

/** 型 C: 対比 (VS)。左右に 2 つの値、中央に VS */
export function ThumbVersus({ theme = THEME }: { theme?: NeonTheme }) {
  const side = (label: string, value: string, unit: string, color: string, icon: IconName) => (
    <NeonPanel
      theme={theme}
      active
      color={color}
      style={{
        width: 470,
        height: 400,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
      }}
    >
      <Icon name={icon} size={90} color={color} glow />
      <div style={{ fontSize: 46, fontWeight: 900 }}>{label}</div>
      <div
        style={{
          fontSize: 150,
          fontWeight: 900,
          lineHeight: 1,
          color,
          textShadow: textGlow(color, 1.2),
        }}
      >
        {value}
        <span style={{ fontSize: 70 }}>{unit}</span>
      </div>
    </NeonPanel>
  );
  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, color: theme.text }}>
      <NeonBackground theme={theme} width={1280} height={720} drift={false} />
      <div
        style={{
          position: "absolute",
          top: 26,
          left: 0,
          right: 0,
          textAlign: "center",
          fontSize: 96,
          fontWeight: 900,
          WebkitTextStroke: `6px ${theme.base}`,
          paintOrder: "stroke fill",
        }}
      >
        確認が<span style={{ color: theme.warn, textShadow: textGlow(theme.warn, 1) }}>13倍</span>
        速い
      </div>
      <div
        style={{
          position: "absolute",
          top: 210,
          left: 50,
          right: 50,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {side("手作業", "4.0", "分", theme.secondary, "triangleAlert")}
        {side("Kumo", "0.3", "分", theme.primary, "zap")}
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 340,
          textAlign: "center",
          fontSize: 120,
          fontWeight: 900,
          fontStyle: "italic",
          color: theme.text,
          textShadow: `${glitchShadow(6)}, ${textGlow("#ffffff", 0.8)}`,
        }}
      >
        VS
      </div>
    </AbsoluteFill>
  );
}

// --- 計測の比較用 ----------------------------------------------------------------

/** 今の描画に近い見た目 (斜めのグラデーション・パネル・字幕・下から出る動き) */
export function PlainScene() {
  const frame = useCurrentFrame();
  const active = Math.min(2, Math.floor(frame / LINE_FRAMES));
  return (
    <AbsoluteFill
      style={{
        background: "linear-gradient(135deg, #14171f, #1f2433)",
        color: "#f2f4f8",
        fontFamily: FONT_FAMILY,
        padding: 100,
      }}
    >
      <div style={{ fontSize: 56, fontWeight: 800, color: "#5ec2ff", marginBottom: 40 }}>
        注目される理由
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        {BULLETS.slice(0, active + 1).map((b, i) => {
          const t = interpolate(frame - i * LINE_FRAMES, [0, 10], [0, 1], clamp);
          return (
            <div
              key={b.text}
              style={{
                opacity: t,
                transform: `translateY(${(1 - t) * 24}px)`,
                background: "#262c3d",
                borderRadius: 28,
                padding: 48,
                borderLeft: "10px solid #5ec2ff",
                boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
                fontSize: 48,
                fontWeight: 600,
              }}
            >
              {b.text}
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: "absolute",
          left: 100,
          right: 100,
          bottom: 90,
          textAlign: "center",
          fontSize: 54,
          fontWeight: 700,
          textShadow: "0 0 8px rgba(0,0,0,0.55), 0 2px 4px rgba(0,0,0,0.6)",
        }}
      >
        規則は、設定の隣に置いた小さな定義ファイルに書くだけです。
      </div>
    </AbsoluteFill>
  );
}

/**
 * 画面全体の bloom (光のにじみ) を CSS で作る案: 同じ場面をぼかして明るくし、
 * 上に「スクリーン」で重ねる。場面を 2 回描くので重い。
 */
export function BloomScene() {
  return (
    <AbsoluteFill>
      <BulletsScene />
      <AbsoluteFill
        style={{
          filter: "blur(14px) brightness(1.6)",
          mixBlendMode: "screen",
          opacity: 0.55,
        }}
      >
        <BulletsScene />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** 事前に描いた背景の画像を使う版 (背景は動かない) */
export function BakedScene() {
  return <BulletsScene bakedBackground={staticFile("bg-cyan.png")} drift={false} />;
}

/** 背景だけ (事前に描く画像を作るため) */
export function BackgroundOnly() {
  return <NeonBackground theme={THEME} width={1920} height={1080} drift={false} />;
}
