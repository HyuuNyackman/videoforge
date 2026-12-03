// CrowdGPT の紹介動画 (試作)。ネオン HUD の見た目で、語りの文の時刻に場面を合わせる。
import type { ReactNode } from "react";
import { AbsoluteFill, Audio, Composition, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "../../../src/render/remotion/font.js";
import { FONT_FAMILY } from "../../../src/render/remotion/style.js";
import { SubtitleText } from "../common.js";
import { loadMockFonts } from "../fonts.js";
import shareTechMono from "../patterns/fonts/sharetechmono/ShareTechMono-400.ttf";
import { alpha, textGlow } from "../tokens.js";
import type { NarrationTiming } from "./audio.js";
import { cameraAt, cuesFrom, type Cues } from "./cues.js";
import { Diagram } from "./diagram.js";
import { DataCenterKill, TitleGlitch } from "./intro.js";
import { prog } from "./math.js";
import { CROWDGPT_ID } from "./id.js";
import { NARRATION, SOURCE_URL, voiceCredit } from "./narration.js";
import { Numbers } from "./numbers.js";
import { C, MONO, SUBTITLE } from "./theme.js";
import { World } from "./world.js";

export type CrowdProps = { timing: NarrationTiming; styleId: number };

const PLACEHOLDER: NarrationTiming = {
  starts: [12, 111, 250, 440, 600, 800, 930],
  ends: [100, 240, 430, 590, 790, 915, 1024],
  totalFrames: 1060,
};

const TAGS = ["SCAN", "LINK", "DISPATCH / TRAIN", "COMPARE / MERGE", "SCALE", "NETWORK"] as const;

function Backdrop() {
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse 75% 62% at 50% 42%, ${C.glow} 0%, ${C.bg} 100%)`,
      }}
    />
  );
}

function Scanlines() {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <AbsoluteFill
        style={{
          background:
            "repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.16) 1px, transparent 1px, transparent 4px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          width: 1920,
          height: 160,
          top: ((frame * 5) % 1400) - 300,
          background: `linear-gradient(180deg, transparent, ${alpha(C.cyan, 0.05)}, transparent)`,
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse 85% 80% at 50% 50%, transparent 55%, rgba(0,0,8,0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}

function Subtitles({ cues }: { cues: Cues }) {
  const frame = useCurrentFrame();
  return (
    <>
      {NARRATION.map((line, i) => {
        const start = i === 0 ? 4 : (cues.lineS[i] ?? 0) - 3;
        const end = i === NARRATION.length - 1 ? cues.total : (cues.lineS[i + 1] ?? 0) - 3;
        if (frame < start || frame >= end) return null;
        const k = prog(frame, start, start + 6);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: SUBTITLE.left,
              right: SUBTITLE.right,
              top: SUBTITLE.top,
              height: SUBTITLE.height,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 40px",
              border: `2px solid ${C.magenta}`,
              background: "rgba(5,6,15,0.88)",
              boxShadow: `0 0 24px ${alpha(C.magenta, 0.3)}`,
              opacity: k,
              transform: `translateY(${(1 - k) * 10}px)`,
            }}
          >
            <SubtitleText
              text={line.display}
              style={{
                fontSize: 46,
                fontWeight: 700,
                lineHeight: 1.5,
                color: C.text,
                textAlign: "center",
              }}
              emStyle={{ color: C.yellow, textShadow: textGlow(C.yellow, 0.4) }}
            />
          </div>
        );
      })}
    </>
  );
}

function Hud({ cues, styleId }: { cues: Cues; styleId: number }) {
  const frame = useCurrentFrame();
  let idx = 0;
  cues.s.forEach((s, i) => {
    if (frame >= s - 6) idx = i;
  });
  const sec = (frame / 30).toFixed(1).padStart(4, "0");
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: 96,
          right: 96,
          top: 36,
          display: "flex",
          justifyContent: "space-between",
          fontFamily: MONO,
          fontSize: 30,
          letterSpacing: "0.12em",
          color: C.cyan,
        }}
      >
        <span>
          SYS // <span style={{ color: C.magenta }}>{TAGS[idx]}</span>
        </span>
        <span style={{ color: C.muted }}>T+{sec}s</span>
      </div>
      <div
        style={{
          position: "absolute",
          left: 96,
          right: 96,
          top: 1030,
          display: "flex",
          justifyContent: "space-between",
          fontFamily: FONT_FAMILY,
          fontSize: 24,
          color: C.muted,
        }}
      >
        <span>{voiceCredit(styleId)}</span>
        <span>出典: {SOURCE_URL.replace("https://", "")}</span>
      </div>
    </>
  );
}

function Main({ timing, styleId }: CrowdProps): ReactNode {
  const frame = useCurrentFrame();
  const cues = cuesFrom(timing);
  const cam = cameraAt(frame, cues);
  const s2 = cues.s[1] ?? 0;
  const s3 = cues.s[2] ?? 0;
  const s6 = cues.s[5] ?? 0;
  const world1 =
    prog(frame, 0, 8) *
    (1 - prog(frame, s3 - 14, s3 + 4)) *
    (1 - 0.65 * prog(frame, s2 + 18, s2 + 40));
  const world2 = prog(frame, s6 - 14, s6 + 6);
  const fadeOut = 1 - prog(frame, cues.total - 14, cues.total);
  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, background: "#000" }}>
      <Audio src={staticFile("narration.wav")} />
      <Backdrop />
      <AbsoluteFill
        style={{
          transform: `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.scale})`,
          transformOrigin: "960px 466px",
          opacity: fadeOut,
        }}
      >
        {world1 > 0.001 && (
          <AbsoluteFill style={{ opacity: world1 }}>
            <World lightStart={(cues.s[0] ?? 0) + 40} lightGap={4} linkStart={s2 + 6} />
          </AbsoluteFill>
        )}
        <DataCenterKill t0={4} kill={(cues.s[0] ?? 0) + 28} gone={(cues.s[0] ?? 0) + 52} />
        <TitleGlitch t0={s2 + 30} out={s3 - 6} text="CrowdGPT" />
        <Diagram cues={cues} />
        {world2 > 0.001 && (
          <AbsoluteFill style={{ opacity: world2 }}>
            <World lightStart={s6 - 14} lightGap={2} linkStart={-9999} hub />
          </AbsoluteFill>
        )}
      </AbsoluteFill>
      <Numbers cues={cues} />
      <Scanlines />
      <Hud cues={cues} styleId={styleId} />
      <div style={{ opacity: fadeOut }}>
        <Subtitles cues={cues} />
      </div>
    </AbsoluteFill>
  );
}

export function CrowdRoot() {
  loadFont();
  loadMockFonts([{ family: "Share Tech Mono", url: shareTechMono }]);
  return (
    <Composition
      id={CROWDGPT_ID}
      component={Main}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={PLACEHOLDER.totalFrames}
      defaultProps={{ timing: PLACEHOLDER, styleId: 8 } satisfies CrowdProps}
      calculateMetadata={({ props }) => ({ durationInFrames: props.timing.totalFrames })}
    />
  );
}
