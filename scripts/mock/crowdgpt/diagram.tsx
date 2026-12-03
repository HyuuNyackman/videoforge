// 山場 (文 3〜4): サーバーが仕事を配り、3 台ずつの組が学習し、差分が戻り、比べて、外れた 1 つを捨て、
// 残りを全体のモデルにまとめる。時刻は文の長さからの割合で決める (cues.at)。
import type { CSSProperties, ReactNode } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Icon } from "../icons.js";
import { alpha, textGlow } from "../tokens.js";
import { at, type Cues } from "./cues.js";
import { Flow } from "./flow.js";
import { easeInOut, easeOut, hump, lerp, lerpPt, prog, pulse } from "./math.js";
import { C, MONO, type Pt } from "./theme.js";

const SERVER: Pt = { x: 800, y: 520 };
const GROUPS: readonly Pt[] = [
  { x: 300, y: 262 },
  { x: 300, y: 690 },
  { x: 800, y: 250 },
];
const TRI: readonly Pt[] = [
  { x: 0, y: -84 },
  { x: 80, y: 46 },
  { x: -80, y: 46 },
];
const TRAY = { x: 1440, y: 320, w: 640, h: 310 };
const SLOTS: readonly Pt[] = [-210, 0, 210].map((dx) => ({ x: TRAY.x + dx, y: TRAY.y + 14 }));
const BRAIN: Pt = { x: 1440, y: 650 };

/** 3 つの差分の棒。0 と 1 は近く、2 は外れている */
const BARS: readonly (readonly number[])[] = [
  [0.5, 0.72, 0.4, 0.8, 0.6],
  [0.55, 0.68, 0.45, 0.76, 0.63],
  [0.92, 0.18, 0.88, 0.12, 0.9],
];

interface PcInfo {
  index: number;
  group: number;
  pos: Pt;
}
const PCS: PcInfo[] = GROUPS.flatMap((g, gi) =>
  TRI.map((o, j) => ({ index: gi * 3 + j, group: gi, pos: { x: g.x + o.x, y: g.y + o.y } })),
);

export function Diagram({ cues }: { cues: Cues }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = cues.s[2] ?? 0;
  const t3 = (f: number) => at(cues, 3, f);
  const t4 = (f: number) => at(cues, 4, f);
  const s5 = cues.s[4] ?? 0;

  const show = prog(frame, a - 16, a + 2) * (1 - prog(frame, s5 - 10, s5 + 8));
  if (show <= 0) return null;
  const exitZoom = 1 + 0.18 * easeInOut(prog(frame, s5 - 10, s5 + 8));

  const dispatch = (pc: PcInfo) => t3(0.14) + pc.group * 5 + (pc.index % 3) * 3;
  const TRAVEL = 40;
  const arrive = (pc: PcInfo) => dispatch(pc) + TRAVEL;
  const learnEnd = t4(0.08);
  const retStart = (pc: PcInfo) => t4(0.04) + pc.group * 4 + (pc.index % 3) * 3;
  const RET = 36;
  const retArrive = (pc: PcInfo) => retStart(pc) + RET;

  // 皿と差分の動き
  const trayIn = spring({ frame: frame - t4(0.26), fps, config: { damping: 14, stiffness: 140 } });
  const emit = [0, 1, 2].map((i) => prog(frame, t4(0.3 + i * 0.03), t4(0.42 + i * 0.03), easeOut));
  const scan = prog(frame, t4(0.46), t4(0.56));
  const redK = prog(frame, t4(0.54), t4(0.6));
  const shakeK = prog(frame, t4(0.56), t4(0.66));
  const eject = prog(frame, t4(0.66), t4(0.8), easeInOut);
  const merge = prog(frame, t4(0.8), t4(0.87), easeInOut);
  const toBrain = prog(frame, t4(0.87), t4(0.97), easeInOut);
  const brainLevel = prog(frame, t4(0.95), t4(1.04), easeOut);

  const serverFlash = Math.max(
    ...PCS.map((p) => hump(prog(frame, retArrive(p) - 4, retArrive(p) + 10))),
    hump(prog(frame, dispatch(PCS[0]!) - 6, dispatch(PCS[0]!) + 18)),
  );

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: show,
        transform: `scale(${exitZoom})`,
        transformOrigin: "960px 466px",
      }}
    >
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {/* 線 */}
        {PCS.map((p) => {
          const k = prog(frame, a - 8 + p.index * 1.5, a + 12 + p.index * 1.5, easeOut);
          const end = lerpPt(SERVER, p.pos, k);
          return (
            <line
              key={p.index}
              x1={SERVER.x}
              y1={SERVER.y}
              x2={end.x}
              y2={end.y}
              stroke={alpha(C.cyan, 0.28)}
              strokeWidth={2}
            />
          );
        })}
        {/* 組の輪 */}
        {GROUPS.map((g, gi) => (
          <circle
            key={gi}
            cx={g.x}
            cy={g.y + 2}
            r={150}
            fill="none"
            stroke={alpha(C.violet, 0.4 * prog(frame, a - 4, a + 14))}
            strokeWidth={2}
            strokeDasharray="10 12"
            strokeDashoffset={-frame * 0.6}
          />
        ))}
        {/* 配る粒: 重み (水色) とデータ (紫) */}
        {PCS.map((p) => (
          <g key={`d${p.index}`}>
            <Flow
              from={SERVER}
              to={p.pos}
              color={C.cyan}
              start={dispatch(p)}
              travel={TRAVEL}
              count={3}
              gap={9}
              size={6}
            />
            <Flow
              from={SERVER}
              to={p.pos}
              color={C.violet}
              start={dispatch(p) + 4}
              travel={TRAVEL}
              count={3}
              gap={9}
              size={6}
              bend={10}
            />
          </g>
        ))}
        {/* 戻る粒: 差分 (黄) */}
        {PCS.map((p) => (
          <Flow
            key={`r${p.index}`}
            from={p.pos}
            to={SERVER}
            color={C.yellow}
            start={retStart(p)}
            travel={RET}
            count={3}
            gap={7}
            size={6.5}
          />
        ))}
        {/* まとめた差分がモデルへ */}
        {toBrain > 0 && toBrain < 1 && (
          <Flow
            from={{ x: TRAY.x, y: TRAY.y + 14 }}
            to={{ x: BRAIN.x, y: BRAIN.y - 90 }}
            color={C.green}
            start={t4(0.87)}
            travel={t4(0.97) - t4(0.87)}
            count={1}
            gap={0}
            size={13}
          />
        )}
      </svg>

      {/* サーバー */}
      <Node
        pos={SERVER}
        appear={spring({ frame: frame - (a - 14), fps, config: { damping: 12, stiffness: 150 } })}
      >
        <div
          style={{
            position: "absolute",
            left: -150,
            top: -150,
            width: 300,
            height: 300,
            background: `radial-gradient(circle, ${alpha(C.cyan, 0.2 + 0.4 * serverFlash)} 0%, transparent 66%)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            left: -86,
            top: -86,
            width: 172,
            height: 172,
            borderRadius: 86,
            border: `3px solid ${alpha(C.cyan, 0.6 + 0.4 * serverFlash)}`,
            background: alpha(C.bg, 0.8),
            boxShadow: `0 0 ${24 + 40 * serverFlash}px ${alpha(C.cyan, 0.5)}, inset 0 0 20px ${alpha(C.cyan, 0.25)}`,
          }}
        />
        <div style={{ position: "absolute", left: -52, top: -52 }}>
          <Icon name="server" size={104} color={C.cyan} glow strokeWidth={1.7} />
        </div>
        <Label y={112} color={C.cyan}>
          サーバー
        </Label>
      </Node>

      {/* 組と PC */}
      {GROUPS.map((g, gi) => (
        <div
          key={gi}
          style={{
            position: "absolute",
            left: g.x,
            top: g.y,
            width: 0,
            height: 0,
            opacity: prog(frame, a - 2, a + 10),
          }}
        >
          <div
            style={{
              position: "absolute",
              left: -60,
              top: -16,
              width: 120,
              textAlign: "center",
              fontFamily: MONO,
              fontSize: 24,
              letterSpacing: "0.08em",
              color: alpha(C.violet, 0.95),
            }}
          >
            組{gi + 1}
          </div>
        </div>
      ))}
      {PCS.map((p) => {
        const born = spring({
          frame: frame - (a - 10 + p.index * 2),
          fps,
          config: { damping: 11, stiffness: 160 },
        });
        const learn = prog(frame, arrive(p), learnEnd);
        const learning = frame >= arrive(p) && frame < retStart(p) + 6;
        const hit = hump(prog(frame, arrive(p) - 2, arrive(p) + 14));
        const done = frame >= retStart(p);
        return (
          <PcNode
            key={p.index}
            pos={p.pos}
            appear={born}
            learn={learn}
            learning={learning}
            hit={hit}
            done={done}
            beat={pulse(frame, 14, p.index * 3)}
            spin={frame * 7}
          />
        );
      })}

      {/* 皿: 組 1 の 3 つの差分 */}
      <div
        style={{
          position: "absolute",
          left: TRAY.x - TRAY.w / 2,
          top: TRAY.y - TRAY.h / 2,
          width: TRAY.w,
          height: TRAY.h,
          border: `2px solid ${alpha(C.cyan, 0.55 * trayIn)}`,
          background: alpha(C.bg, 0.7 * trayIn),
          boxShadow: `0 0 28px ${alpha(C.cyan, 0.2 * trayIn)}`,
          opacity: trayIn,
          transform: `scale(${0.9 + 0.1 * trayIn})`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 22,
            top: 14,
            fontFamily: MONO,
            fontSize: 26,
            letterSpacing: "0.12em",
            color: C.cyan,
          }}
        >
          組 1 の差分を比べる
        </div>
        <Corners />
        {scan > 0 && scan < 1 && (
          <div
            style={{
              position: "absolute",
              left: 20 + scan * (TRAY.w - 60),
              top: 54,
              width: 4,
              height: TRAY.h - 76,
              background: C.cyan,
              boxShadow: `0 0 24px ${C.cyan}, 0 0 60px ${alpha(C.cyan, 0.6)}`,
            }}
          />
        )}
        {/* 判定の札 */}
        {redK > 0.5 && eject < 0.2 && (
          <div style={{ ...tag, left: 490, top: TRAY.h - 56, color: C.red, borderColor: C.red }}>
            外れ
          </div>
        )}
        {scan >= 1 && eject < 0.4 && (
          <>
            <div
              style={{ ...tag, left: 60, top: TRAY.h - 56, color: C.green, borderColor: C.green }}
            >
              近い
            </div>
            <div
              style={{ ...tag, left: 270, top: TRAY.h - 56, color: C.green, borderColor: C.green }}
            >
              近い
            </div>
          </>
        )}
      </div>
      {[0, 1, 2].map((i) => {
        const slot = SLOTS[i]!;
        const from = lerpPt(SERVER, slot, 0);
        let pos = lerpPt(from, slot, emit[i]!);
        let scale = 0.3 + 0.7 * emit[i]!;
        let opacity = emit[i]! > 0 ? 1 : 0;
        let rot = 0;
        let red = 0;
        if (i === 2) {
          red = redK;
          const shake =
            shakeK > 0 && shakeK < 1 ? Math.sin(frame * 2.8) * 9 * (1 - 0.3 * shakeK) : 0;
          pos = { x: slot.x + shake + eject * 300, y: slot.y - eject * 260 };
          rot = eject * 50;
          scale = scale * (1 - 0.4 * eject);
          opacity = opacity * (1 - prog(eject, 0.6, 1));
        } else {
          // 残り 2 つは、中央へ寄って 1 つに合わさる
          const target = { x: TRAY.x, y: slot.y };
          pos = lerpPt(pos, target, merge);
          scale = scale * (1 - 0.35 * merge);
          opacity = opacity * (1 - prog(merge, 0.85, 1));
        }
        return (
          <DiffChip
            key={i}
            pos={pos}
            bars={BARS[i]!}
            red={red}
            scale={scale}
            opacity={opacity}
            rot={rot}
            hot={i < 2 && scan > 0 && scan < 1 ? 1 : 0}
          />
        );
      })}
      {/* 合わさる光 */}
      {merge > 0 && toBrain < 0.05 && (
        <div
          style={{
            position: "absolute",
            left: TRAY.x - 120,
            top: SLOTS[0]!.y - 120,
            width: 240,
            height: 240,
            borderRadius: 120,
            background: `radial-gradient(circle, ${alpha(C.green, 0.7 * hump(merge))} 0%, transparent 70%)`,
          }}
        />
      )}
      {/* 弾かれた外れ値の × */}
      {eject > 0 && eject < 0.8 && (
        <div
          style={{
            position: "absolute",
            left: SLOTS[2]!.x - 60,
            top: SLOTS[2]!.y - 60,
            opacity: hump(eject / 0.8),
            transform: `scale(${1 + eject * 0.6})`,
          }}
        >
          <Icon name="x" size={120} color={C.red} glow strokeWidth={3} />
        </div>
      )}

      {/* 全体のモデル */}
      <Node pos={BRAIN} appear={prog(frame, a - 4, a + 14, easeOut)}>
        <BrainModel level={brainLevel} frame={frame} />
      </Node>
    </div>
  );
}

const tag: CSSProperties = {
  position: "absolute",
  fontFamily: MONO,
  fontSize: 24,
  padding: "2px 18px",
  border: "2px solid",
  letterSpacing: "0.1em",
};

function Node({ pos, appear, children }: { pos: Pt; appear: number; children: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        left: pos.x,
        top: pos.y,
        width: 0,
        height: 0,
        opacity: Math.min(1, appear),
        transform: `scale(${Math.max(0, appear)})`,
      }}
    >
      {children}
    </div>
  );
}

function Label({ y, color, children }: { y: number; color: string; children: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        left: -160,
        top: y,
        width: 320,
        textAlign: "center",
        fontSize: 30,
        fontWeight: 700,
        color,
        textShadow: textGlow(color, 0.5),
      }}
    >
      {children}
    </div>
  );
}

function Corners() {
  const s: CSSProperties = {
    position: "absolute",
    width: 22,
    height: 22,
    borderColor: C.magenta,
    borderStyle: "solid",
  };
  return (
    <>
      <div style={{ ...s, left: -2, top: -2, borderWidth: "3px 0 0 3px" }} />
      <div style={{ ...s, right: -2, top: -2, borderWidth: "3px 3px 0 0" }} />
      <div style={{ ...s, left: -2, bottom: -2, borderWidth: "0 0 3px 3px" }} />
      <div style={{ ...s, right: -2, bottom: -2, borderWidth: "0 3px 3px 0" }} />
    </>
  );
}

/** PC 1 台。学習の輪 (進捗と回る弧) と、GPU のチップ (脈打つ) */
function PcNode({
  pos,
  appear,
  learn,
  learning,
  hit,
  done,
  beat,
  spin,
}: {
  pos: Pt;
  appear: number;
  learn: number;
  learning: boolean;
  hit: number;
  done: boolean;
  beat: number;
  spin: number;
}) {
  const R = 44;
  const circ = 2 * Math.PI * R;
  const chipColor = learning ? C.yellow : done ? C.cyan : C.muted;
  const chipScale = 1 + (learning ? 0.2 * beat : 0) + 0.3 * hit;
  return (
    <Node pos={pos} appear={appear}>
      <div
        style={{
          position: "absolute",
          left: -90,
          top: -90,
          width: 180,
          height: 180,
          background: `radial-gradient(circle, ${alpha(learning ? C.yellow : C.cyan, 0.12 + 0.3 * hit + (learning ? 0.1 * beat : 0))} 0%, transparent 68%)`,
        }}
      />
      <svg
        width={120}
        height={120}
        style={{ position: "absolute", left: -60, top: -60, overflow: "visible" }}
      >
        <circle
          cx={60}
          cy={60}
          r={R}
          fill={alpha(C.bg, 0.85)}
          stroke={alpha(C.cyan, 0.25)}
          strokeWidth={4}
        />
        <circle
          cx={60}
          cy={60}
          r={R}
          fill="none"
          stroke={C.cyan}
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray={`${circ * learn} ${circ}`}
          transform="rotate(-90 60 60)"
          style={{ filter: `drop-shadow(0 0 6px ${C.cyan})` }}
        />
        {learning && (
          <circle
            cx={60}
            cy={60}
            r={R + 8}
            fill="none"
            stroke={alpha(C.yellow, 0.9)}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={`28 ${2 * Math.PI * (R + 8) - 28}`}
            transform={`rotate(${spin} 60 60)`}
          />
        )}
      </svg>
      <div style={{ position: "absolute", left: -22, top: -26 }}>
        <Icon name="monitor" size={44} color={C.text} strokeWidth={1.8} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 20,
          top: 14,
          width: 38,
          height: 38,
          borderRadius: 9,
          background: alpha(C.bg, 0.95),
          border: `2px solid ${chipColor}`,
          boxShadow: learning ? `0 0 ${14 + 16 * beat}px ${alpha(C.yellow, 0.8)}` : "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transform: `scale(${chipScale})`,
        }}
      >
        <Icon name="cpu" size={26} color={chipColor} glow={learning} strokeWidth={1.8} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 8,
          top: 56,
          width: 62,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 17,
          color: chipColor,
        }}
      >
        GPU
      </div>
    </Node>
  );
}

/** 差分の札: Δ と、5 本の棒 */
function DiffChip({
  pos,
  bars,
  red,
  scale,
  opacity,
  rot,
  hot,
}: {
  pos: Pt;
  bars: readonly number[];
  red: number;
  scale: number;
  opacity: number;
  rot: number;
  hot: number;
}) {
  if (opacity <= 0.01) return null;
  const color = red > 0.5 ? C.red : C.yellow;
  return (
    <div
      style={{
        position: "absolute",
        left: pos.x - 85,
        top: pos.y - 70,
        width: 170,
        height: 140,
        opacity,
        transform: `rotate(${rot}deg) scale(${scale})`,
        border: `3px solid ${color}`,
        background: alpha(red > 0.5 ? "#2a0710" : C.bg, 0.92),
        boxShadow: `0 0 ${18 + 24 * red + 20 * hot}px ${alpha(color, 0.55)}`,
      }}
    >
      <div
        style={{ position: "absolute", left: 12, top: 4, fontFamily: MONO, fontSize: 30, color }}
      >
        Δ
      </div>
      <div
        style={{
          position: "absolute",
          left: 16,
          right: 16,
          bottom: 14,
          height: 78,
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
        }}
      >
        {bars.map((h, i) => (
          <div
            key={i}
            style={{
              width: 18,
              height: `${h * 100}%`,
              background: color,
              boxShadow: `0 0 10px ${alpha(color, 0.8)}`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** 全体のモデル (脳と回路のアイコン)。`level` が 1 になると一段明るくなる */
function BrainModel({ level, frame }: { level: number; frame: number }) {
  const lum = lerp(0.5, 1, level);
  const burst = hump(level);
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: -170,
          top: -170,
          width: 340,
          height: 340,
          background: `radial-gradient(circle, ${alpha(C.green, 0.12 + 0.5 * level + 0.2 * burst)} 0%, transparent 68%)`,
        }}
      />
      {level > 0 && level < 1 && (
        <div
          style={{
            position: "absolute",
            left: -90 - level * 90,
            top: -90 - level * 90,
            width: 180 + level * 180,
            height: 180 + level * 180,
            borderRadius: "50%",
            border: `3px solid ${alpha(C.green, 0.9 * (1 - level))}`,
          }}
        />
      )}
      <div style={{ position: "absolute", left: -78, top: -78, opacity: lum }}>
        <Icon
          name="brainCircuit"
          size={156}
          color={level > 0.5 ? C.green : C.cyan}
          glow
          strokeWidth={1.6}
        />
      </div>
      <div
        style={{ position: "absolute", left: -108, top: 92, width: 216, display: "flex", gap: 6 }}
      >
        {[0, 1, 2, 3, 4].map((i) => {
          const on = i < 2 || (i === 2 && level > 0.3);
          return (
            <div
              key={i}
              style={{
                flex: 1,
                height: 12,
                background: on ? C.green : alpha(C.muted, 0.3),
                boxShadow: on
                  ? `0 0 ${10 + 10 * pulse(frame, 30, i * 4)}px ${alpha(C.green, 0.8)}`
                  : "none",
              }}
            />
          );
        })}
      </div>
      <Label y={104} color={C.green}>
        全体のモデル
      </Label>
    </>
  );
}
