// パターン 2: ターミナル / ブラウン管。緑の蛍光体の文字、走査線、画面の丸み。
// 文字は M PLUS 1 Code (OFL)。ゆれやノイズは使わず、同じフレームは何度描いても同じ。
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import mono400 from "./fonts/mplus1code/MPLUS1Code-400.ttf";
import mono700 from "./fonts/mplus1code/MPLUS1Code-700.ttf";
import { Icon, LANDSCAPE as L, SubtitleText, chapterLabel, type HookContent } from "../common.js";
import type { MockPattern } from "../pattern.js";
import { alpha } from "../tokens.js";

const C = {
  outside: "#050705",
  screen: "#031a0a",
  green: "#33ff66",
  dim: "#1f9e45",
  amber: "#ffb000",
  text: "#c8ffd6",
  muted: "#4f8a5f",
  plate: "#010a04",
} as const;
const MONO = '"M PLUS 1 Code", monospace';
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 字を 1 字ずつ打つ (2 フレームに 1 字) */
function typed(text: string, frame: number, start: number): string {
  const n = Math.max(0, Math.floor((frame - start) / 2));
  return Array.from(text).slice(0, n).join("");
}

/** 文字の棒 `[###.......]`。10 区切りで、今の章の進み具合まで埋める */
function textBar(chapter: number, chapters: number, inChapter: number): string {
  const cells = 10;
  const filled = Math.ceil(((chapter - 1 + inChapter) / chapters) * cells);
  return `[${"#".repeat(filled)}${".".repeat(cells - filled)}]`;
}

function TerminalScene({ content }: { content: HookContent }) {
  const frame = useCurrentFrame();
  const label = chapterLabel(content.chapter, content.chapters);
  const line1 = typed(content.titleLines[0], frame, 4);
  const line2 = typed(content.titleLines[1], frame, 4 + content.titleLines[0].length * 2 + 2);
  const cursorOn = Math.floor((frame + 15) / 15) % 2 === 0;
  const glow2 = `0 0 4px ${alpha(C.green, 0.9)}, 0 0 16px ${alpha(C.green, 0.5)}`;
  const glow1 = `0 0 2px ${alpha(C.green, 0.7)}`;
  // 画面の電源: 入りで横の線から開く
  const open = interpolate(frame, [0, 8], [0.02, 1], clamp);
  const screenW = L.width - 2 * 48;
  const screenH = L.height - 2 * 36;
  return (
    <AbsoluteFill style={{ background: C.outside, fontFamily: MONO }}>
      {/* ベゼルの中の画面 */}
      <div
        style={{
          position: "absolute",
          left: 48,
          top: 36,
          width: screenW,
          height: screenH,
          borderRadius: 48,
          overflow: "hidden",
          background: `radial-gradient(ellipse 80% 70% at 50% 45%, #06301a 0%, ${C.screen} 75%)`,
          transform: `scaleY(${open})`,
          boxShadow: `0 0 0 3px #0e140f`,
        }}
      >
        {/* 走査線: 3px ごとに 1px の暗い線 */}
        <AbsoluteFill
          style={{
            backgroundImage:
              "repeating-linear-gradient(to bottom, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 2px, rgba(0,0,0,0.28) 2px, rgba(0,0,0,0.28) 3px)",
          }}
        />
        {/* 端を暗くして丸みを出す */}
        <AbsoluteFill
          style={{ boxShadow: "inset 0 0 220px 40px rgba(0,0,0,0.75)", borderRadius: 48 }}
        />
      </div>

      {/* プロンプトの行 (上の帯) */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.headerTop + 8,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontSize: 32,
          fontWeight: 400,
          color: C.dim,
          textShadow: glow1,
        }}
      >
        <div>
          <span>kumo@demo:~$ kumo check ./config.yaml</span>
          <span style={{ color: C.green, fontWeight: 700 }}>
            {"  # "}
            {label} {content.section}
          </span>
        </div>
        <div
          style={{
            color: C.amber,
            display: "flex",
            alignItems: "center",
            gap: 10,
            textShadow: "none",
          }}
        >
          <Icon name={content.tagIcon} size={30} color={C.amber} strokeWidth={2} />
          <span style={{ fontWeight: 700 }}>[{content.tag}]</span>
        </div>
      </div>

      {/* パネル: アイコンの枠と題 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.panelTop,
          height: L.panelBottom - L.panelTop,
          display: "flex",
          alignItems: "center",
          gap: 72,
        }}
      >
        {/* 罫線の枠 (`+--+` の見た目を 1px の線と角の `+` で出す) */}
        <div
          style={{
            position: "relative",
            width: 360,
            height: 330,
            flexShrink: 0,
            border: `2px dashed ${C.green}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: C.green,
            fontWeight: 700,
            fontSize: 32,
          }}
        >
          {[
            { left: -14, top: -22 },
            { right: -14, top: -22 },
            { left: -14, bottom: -22 },
            { right: -14, bottom: -22 },
          ].map((pos, i) => (
            <span
              key={i}
              style={{ position: "absolute", lineHeight: 1, background: C.screen, ...pos }}
            >
              +
            </span>
          ))}
          <Icon name={content.icon} size={200} color={C.green} strokeWidth={1.8} glow />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 30, color: C.muted, fontWeight: 400, marginBottom: 20 }}>
            {"// "}
            {content.kicker}
          </div>
          <div
            style={{
              fontSize: 112,
              fontWeight: 700,
              lineHeight: 1.2,
              color: C.text,
              minHeight: 134,
              textShadow: glow2,
            }}
          >
            {line1}
          </div>
          <div
            style={{
              fontSize: 112,
              fontWeight: 700,
              lineHeight: 1.2,
              color: C.green,
              minHeight: 134,
              textShadow: glow2,
              whiteSpace: "pre",
            }}
          >
            {line2}
            <span style={{ opacity: cursorOn ? 1 : 0, marginLeft: 8 }}>█</span>
          </div>
        </div>
      </div>

      {/* 字幕: 画面より暗い不透明の板 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.subtitleTop,
          height: 158,
          background: C.plate,
          border: `2px solid ${C.dim}`,
          display: "flex",
          alignItems: "center",
          padding: "0 40px",
          gap: 28,
        }}
      >
        <span style={{ color: C.green, fontSize: 52, fontWeight: 700 }}>{">"}</span>
        <SubtitleText
          text={content.subtitle}
          style={{ fontSize: 50, fontWeight: 700, lineHeight: 1.5, color: C.text }}
          emStyle={{
            color: C.amber,
            textDecoration: "underline",
            textUnderlineOffset: 8,
            textDecorationThickness: 4,
          }}
        />
      </div>

      {/* 進み具合: 文字の棒 */}
      <div
        style={{
          position: "absolute",
          left: L.side,
          right: L.side,
          top: L.subtitleTop + 158 + 22,
          fontSize: 28,
          fontWeight: 700,
          color: C.green,
          whiteSpace: "pre",
        }}
      >
        {textBar(content.chapter, content.chapters, content.chapterProgress)} {label}
      </div>
    </AbsoluteFill>
  );
}

export const pattern: MockPattern = {
  id: "02-terminal",
  name: "ターミナル / ブラウン管",
  fonts: [
    { family: "M PLUS 1 Code", url: mono400, weight: "400" },
    { family: "M PLUS 1 Code", url: mono700, weight: "700" },
  ],
  Scene: TerminalScene,
};
