// つかみのデータセンター (赤い × で消える) と、題「CrowdGPT」のグリッチ。
import type { CSSProperties } from "react";
import { random, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Icon } from "../icons.js";
import { alpha, textGlow } from "../tokens.js";
import { easeOut, prog } from "./math.js";
import { C, MONO } from "./theme.js";

/** データセンター: 出る → 赤い × が付く → 揺れて消える。`t0` は出るフレーム、`kill` は × が付くフレーム */
export function DataCenterKill({ t0, kill, gone }: { t0: number; kill: number; gone: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: frame - t0, fps, config: { damping: 13, stiffness: 150 } });
  const x = spring({ frame: frame - kill, fps, config: { damping: 8, stiffness: 260, mass: 0.6 } });
  const out = prog(frame, kill + 14, gone, easeOut);
  if (frame > gone + 2 || enter <= 0.01) return null;
  const shake = frame >= kill && out < 1 ? Math.sin(frame * 2.4) * 6 * (1 - out) : 0;
  const scale = enter * (1 - 0.35 * out);
  return (
    <div
      style={{
        position: "absolute",
        left: 960,
        top: 450,
        opacity: 1 - out,
        transform: `translate(${shake}px, 0) scale(${scale})`,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: -260,
          top: -260,
          width: 520,
          height: 520,
          background: `radial-gradient(circle, ${alpha(x > 0.1 ? C.red : C.cyan, 0.3)} 0%, transparent 65%)`,
        }}
      />
      {/* サーバーのラックが 3 本並んだ形 (server を縦に 3 段) */}
      <div
        style={{
          position: "absolute",
          left: -150,
          top: -135,
          width: 300,
          height: 270,
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        {[0, 1, 2].map((rack) => (
          <div
            key={rack}
            style={{
              width: 88,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              border: `3px solid ${x > 0.1 ? C.muted : C.cyan}`,
              borderRadius: 8,
              background: alpha(C.bg, 0.6),
              boxShadow: `0 0 18px ${alpha(x > 0.1 ? C.muted : C.cyan, 0.4)}`,
            }}
          >
            {[0, 1, 2].map((unit) => (
              <div key={unit} style={{ marginTop: unit === 0 ? 0 : -14 }}>
                <Icon
                  name="server"
                  size={76}
                  color={x > 0.1 ? C.muted : C.cyan}
                  strokeWidth={1.6}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
      {x > 0.01 && (
        <div style={{ position: "absolute", left: -170, top: -170, transform: `scale(${x})` }}>
          <Icon name="x" size={340} color={C.red} glow strokeWidth={2.4} />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: -200,
          top: 168,
          width: 400,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 30,
          letterSpacing: "0.2em",
          color: x > 0.1 ? C.red : C.muted,
        }}
      >
        DATA CENTER
      </div>
    </div>
  );
}

/** 題。`t0` からグリッチで現れ、色ずれをときどき走らせる。`out` の後は消える */
export function TitleGlitch({ t0, out, text }: { t0: number; out: number; text: string }) {
  const frame = useCurrentFrame();
  const local = frame - t0;
  if (local < 0 || frame > out) return null;
  const fade = 1 - prog(frame, out - 10, out);
  const glitching = local < 16 || (local > 70 && local % 90 < 5);
  const r = (seed: string) => random(`${seed}-${frame}`);
  const base: CSSProperties = {
    position: "absolute",
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 200,
    fontWeight: 900,
    letterSpacing: "0.02em",
    whiteSpace: "nowrap",
  };
  const split = glitching ? 8 + r("s") * 22 : 3;
  const show = local < 16 ? (r("v") > 0.35 ? 1 : 0.15) : 1;
  const bands = glitching
    ? [0, 1, 2].map((i) => ({
        top: r(`b${i}`) * 80 + 5,
        h: 8 + r(`h${i}`) * 22,
        dx: (r(`d${i}`) - 0.5) * 90,
      }))
    : [];
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 330,
        width: 1920,
        height: 260,
        opacity: fade * show,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 200,
          right: 200,
          top: -20,
          bottom: -20,
          background: alpha(C.bg, 0.82),
          border: `2px solid ${alpha(C.cyan, 0.5)}`,
          boxShadow: `0 0 40px ${alpha(C.cyan, 0.25)}`,
        }}
      />
      <div
        style={{
          ...base,
          top: 20,
          color: C.magenta,
          transform: `translateX(${split}px)`,
          mixBlendMode: "screen",
        }}
      >
        {text}
      </div>
      <div
        style={{
          ...base,
          top: 20,
          color: C.cyan,
          transform: `translateX(${-split}px)`,
          mixBlendMode: "screen",
        }}
      >
        {text}
      </div>
      <div style={{ ...base, top: 20, color: C.text, textShadow: textGlow(C.cyan, 1.2) }}>
        {text}
      </div>
      {bands.map((b, i) => (
        <div
          key={i}
          style={{
            ...base,
            top: 20,
            color: C.text,
            clipPath: `inset(${b.top}% 0 ${100 - b.top - b.h}% 0)`,
            transform: `translateX(${b.dx}px)`,
            textShadow: textGlow(C.yellow, 0.8),
          }}
        >
          {text}
        </div>
      ))}
    </div>
  );
}
