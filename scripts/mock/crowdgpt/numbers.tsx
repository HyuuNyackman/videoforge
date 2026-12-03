// 文 5: パラメータ数が数え上がり、対応する環境が文字のチップで並ぶ。会社のロゴは使わない。
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { alpha, textGlow } from "../tokens.js";
import { at, type Cues } from "./cues.js";
import { easeOut, prog } from "./math.js";
import { C, MONO } from "./theme.js";

const TARGET = 658_000_000;
const BACKENDS = ["CUDA", "ROCm", "DirectML", "XPU", "MPS"] as const;

export function Numbers({ cues }: { cues: Cues }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s5 = cues.s[4] ?? 0;
  const s6 = cues.s[5] ?? 0;
  const show = prog(frame, s5 - 4, s5 + 8) * (1 - prog(frame, s6 - 12, s6 + 2));
  if (show <= 0) return null;
  const count = prog(frame, s5 + 6, at(cues, 5, 0.4), easeOut);
  const value = Math.round(TARGET * count);
  const done = count >= 1;
  const enter = spring({ frame: frame - (s5 + 2), fps, config: { damping: 14, stiffness: 140 } });
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: show,
        transform: `scale(${1 + 0.05 * (1 - show)})`,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 260,
          right: 260,
          top: 150,
          height: 345,
          border: `2px solid ${alpha(C.cyan, 0.5)}`,
          background: alpha(C.bg, 0.75),
          boxShadow: `0 0 36px ${alpha(C.cyan, 0.2)}`,
          transform: `scale(${0.9 + 0.1 * enter})`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          width: 1920,
          top: 168,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 190,
          lineHeight: 1.1,
          color: done ? C.yellow : C.text,
          textShadow: textGlow(done ? C.yellow : C.cyan, 1.2),
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value.toLocaleString("en-US")}
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          width: 1920,
          top: 368,
          textAlign: "center",
          fontSize: 62,
          fontWeight: 800,
          color: C.text,
          textShadow: textGlow(C.cyan, 0.6),
          letterSpacing: "0.12em",
        }}
      >
        パラメータ
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          width: 1920,
          top: 520,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 28,
          letterSpacing: "0.2em",
          color: C.muted,
          opacity: prog(frame, at(cues, 5, 0.3), at(cues, 5, 0.4)),
        }}
      >
        対応する環境
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          width: 1920,
          top: 580,
          display: "flex",
          justifyContent: "center",
          gap: 26,
        }}
      >
        {BACKENDS.map((name, i) => {
          const k = spring({
            frame: frame - at(cues, 5, 0.36) - i * 3,
            fps,
            config: { damping: 10, stiffness: 180, mass: 0.6 },
          });
          return (
            <div
              key={name}
              style={{
                padding: "14px 34px",
                fontFamily: MONO,
                fontSize: 48,
                color: C.cyan,
                border: `2px solid ${C.cyan}`,
                borderRadius: 40,
                background: alpha(C.cyan, 0.08),
                boxShadow: `0 0 22px ${alpha(C.cyan, 0.4)}`,
                textShadow: textGlow(C.cyan, 0.5),
                opacity: Math.min(1, k),
                transform: `translateY(${(1 - k) * 40}px) scale(${0.6 + 0.4 * k})`,
              }}
            >
              {name}
            </div>
          );
        })}
      </div>
    </div>
  );
}
