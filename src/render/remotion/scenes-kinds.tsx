import { useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import { dimmedOpacity } from "../motion-rules.js";
import type { RenderVisual } from "../schema.js";
import { procedureLayout, versusLayout, warningLayout } from "../scene-layout.js";
import {
  ARROW_FRAMES,
  activeStage,
  blinkOn,
  procedureTiming,
  versusTiming,
  versusWinner,
  warningTiming,
} from "../scene-timing.js";
import { procedureVariant, versusVariant, warningVariant } from "../scene-variants.js";
import { Icon } from "./icons.js";
import { C, alpha, boxGlow } from "./neon.js";
import { CenterText, easeOut, hump, prog, pulse } from "./scene-parts.js";
import { Stage, Tile, fitSize, springAt, type SceneProps } from "./scenes.js";

// 場面の型 (比べる・手順・警告)。面白さは、出るタイミングの気持ちよさ (ばねの跳ね・輪・色) で出し、
// 動きの量は増やさない。動きの時刻は `scene-timing.ts` が決める (同時に動く主役は 2 つまで)。
// 配置は領域の縦横比に合わせるので、縦の画面でも横の画面でも描ける。

type Versus = Extract<RenderVisual, { component: "versus" }>;
type Procedure = Extract<RenderVisual, { component: "procedure" }>;
type Warning = Extract<RenderVisual, { component: "warning" }>;

/** 絶対配置の枠 */
const box = (rect: Rect): React.CSSProperties => ({
  position: "absolute",
  left: rect.x,
  top: rect.y,
  width: rect.width,
  height: rect.height,
  boxSizing: "border-box",
});

// ---- 比べる ----

const VERSUS_PAIRS = [
  [C.cyan, C.magenta],
  [C.green, C.violet],
  [C.yellow, C.cyan],
] as const;

export function VersusScene({ visual, area, n }: SceneProps<Versus>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = versusTiming(visual, n);
  const variant = versusVariant(visual);
  const L = versusLayout(area.width, area.height, visual.rows.length);
  const [leftColor, rightColor] = VERSUS_PAIRS[variant.palette] ?? VERSUS_PAIRS[0];
  const colorOf = (side: "left" | "right") => (side === "left" ? leftColor : rightColor);
  const winner = versusWinner(visual);
  const crown = t.winner === undefined ? 0 : springAt(frame, fps, t.winner.at, 9, 170);
  const crownRing =
    t.winner === undefined ? 0 : prog(frame, t.winner.at, t.winner.at + 12, easeOut);
  const head = springAt(frame, fps, t.header, 11, 160);
  const enter = prog(frame, 0, 6);
  const cellSize = (text: string, rect: Rect) => fitSize(text, rect.width - 36, 46 * L.scale);

  return (
    <Stage area={area}>
      {(["left", "right"] as const).map((side) => {
        const item = visual[side];
        const rect = L.head[side];
        const won = winner === side;
        const lost = winner !== undefined && !won;
        const lift = won ? crown : 0;
        return (
          <div
            key={side}
            style={{ opacity: enter * (lost ? dimmedOpacity(Math.min(1, crown)) : 1) }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                transform: `scale(${0.7 + 0.3 * Math.min(1.12, head) + 0.04 * lift})`,
                transformOrigin: `${rect.x + rect.width / 2}px ${rect.y + rect.height / 2}px`,
              }}
            >
              <Tile
                rect={rect}
                icon={item.icon}
                label={item.label}
                color={colorOf(side)}
                iconSize={Math.round(rect.height * 0.42)}
                labelSize={fitSize(item.label, rect.width - 24, 46 * L.scale)}
                layout="column"
                glow={0.2 + 0.9 * lift}
              />
            </div>
            {won && crownRing > 0 && crownRing < 1 && (
              <div
                style={{
                  ...box(rect),
                  borderRadius: 20,
                  border: `3px solid ${alpha(colorOf(side), 1 - crownRing)}`,
                  transform: `scale(${1 + 0.18 * crownRing})`,
                }}
              />
            )}
          </div>
        );
      })}
      <div
        style={{
          position: "absolute",
          left: area.width / 2 - 34,
          top: L.head.left.y + L.head.left.height / 2 - 34,
          width: 68,
          height: 68,
          borderRadius: 34,
          boxSizing: "border-box",
          border: `2px solid ${C.text}`,
          background: C.bg,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transform: `scale(${Math.min(1.1, head)})`,
          opacity: enter,
        }}
      >
        <CenterText text="VS" size={30} color={C.text} weight={900} glow={0.6} />
      </div>
      {visual.rows.map((row, i) => {
        const at = t.rows[i] ?? 0;
        const verdictAt = t.verdicts[i];
        const k = springAt(frame, fps, at, 12, 170);
        const shown = prog(frame, at, at + 8);
        const v = verdictAt === undefined ? 0 : springAt(frame, fps, verdictAt, 7, 240);
        const flash =
          verdictAt === undefined ? 0 : hump(prog(frame, verdictAt - 2, verdictAt + 14));
        const offset = (1 - Math.min(1, k)) * 70;
        return (
          <div key={i}>
            <div
              style={{
                ...box(L.rows[i]!.label),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: shown,
              }}
            >
              <CenterText
                text={row.label}
                size={Math.round(32 * L.scale)}
                color={C.muted}
                weight={800}
                spacing="0.12em"
              />
            </div>
            {(["left", "right"] as const).map((side) => {
              const rect = L.rows[i]![side];
              const win = verdictAt !== undefined && row.win === side;
              const lose = verdictAt !== undefined && row.win !== undefined && row.win !== side;
              const color = colorOf(side);
              const dx = variant.entry === "slide" ? (side === "left" ? -offset : offset) : 0;
              const dy = variant.entry === "rise" ? offset * 0.6 : 0;
              const text = side === "left" ? row.left : row.right;
              return (
                <div
                  key={side}
                  style={{
                    ...box(rect),
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 16,
                    border: `2px solid ${alpha(color, win ? 0.6 + 0.4 * Math.min(1, v) : 0.45)}`,
                    background: alpha(win ? color : C.bg, win ? 0.1 + 0.12 * flash : 0.7),
                    boxShadow: win
                      ? boxGlow(color, 0.5 + 1.1 * flash * v + 0.3 * Math.min(1, v))
                      : "none",
                    opacity: shown * (lose ? dimmedOpacity(Math.min(1, v)) : 1),
                    // 勝ちは、ばねの跳ねで一瞬だけ大きくなり、元の大きさに戻る
                    transform: `translate(${dx}px, ${dy}px) scale(${win ? 1 + 0.25 * Math.max(0, v - 1) : 1})`,
                  }}
                >
                  <CenterText
                    text={text}
                    size={cellSize(text, rect)}
                    color={lose && v > 0.5 ? C.muted : C.text}
                    weight={800}
                    {...(win ? { glow: 0.8 } : {})}
                  />
                  {win && v > 0.05 && (
                    <div
                      style={{
                        position: "absolute",
                        right: 10,
                        top: 8,
                        transform: `scale(${Math.min(1.2, v)})`,
                      }}
                    >
                      <Icon
                        name="check"
                        size={Math.round(34 * L.scale)}
                        color={color}
                        glow
                        strokeWidth={3}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 手順 ----

const PROCEDURE_COLORS = [C.cyan, C.green, C.magenta, C.yellow] as const;

export function ProcedureScene({ visual, area, n }: SceneProps<Procedure>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = procedureTiming(visual, n);
  const variant = procedureVariant(visual);
  const L = procedureLayout(area.width, area.height, visual.stages.length, variant.zigzag);
  const accent = PROCEDURE_COLORS[variant.palette] ?? C.cyan;
  const active = activeStage(t, frame);
  const enter = prog(frame, 0, 8);
  const last = visual.stages.length - 1;

  return (
    <Stage area={area}>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {L.arrows.map((a, i) => {
          const at = t.arrows[i] ?? 0;
          const draw = prog(frame, at, at + ARROW_FRAMES, easeOut);
          const end = {
            x: a.from.x + (a.to.x - a.from.x) * draw,
            y: a.from.y + (a.to.y - a.from.y) * draw,
          };
          const angle = Math.atan2(a.to.y - a.from.y, a.to.x - a.from.x);
          const head = 18;
          const wing = (d: number) =>
            `${end.x - Math.cos(angle + d) * head},${end.y - Math.sin(angle + d) * head}`;
          // 伸びきった矢印は、次の段が強くなるまで明るく、そのあとは弱める
          const bright = i + 1 === active ? 1 : 0.5;
          return (
            <g key={i}>
              <line
                x1={a.from.x}
                y1={a.from.y}
                x2={a.to.x}
                y2={a.to.y}
                stroke={alpha(C.muted, 0.3)}
                strokeWidth={2}
                strokeDasharray="6 8"
                opacity={enter}
              />
              {draw > 0 && (
                <>
                  <line
                    x1={a.from.x}
                    y1={a.from.y}
                    x2={end.x}
                    y2={end.y}
                    stroke={alpha(accent, bright)}
                    strokeWidth={6}
                    strokeLinecap="round"
                  />
                  <polyline
                    points={`${wing(-0.55)} ${end.x},${end.y} ${wing(0.55)}`}
                    fill="none"
                    stroke={alpha(accent, bright)}
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}
            </g>
          );
        })}
      </svg>
      {visual.stages.map((stage, i) => {
        const rect = L.cards[i]!;
        const on = active === i;
        const past = active > i;
        const k = springAt(frame, fps, t.stages[i] ?? 0, 8, 220);
        const ring = prog(frame, t.stages[i] ?? 0, (t.stages[i] ?? 0) + 12, easeOut);
        const done = i === last && on;
        const color = done ? C.green : on || past ? accent : C.muted;
        const strength = on ? 1 : past ? dimmedOpacity(1) : 0.3;
        const size = Math.min(1.1, k);
        const iconSize = L.iconSize;
        return (
          <div key={i} style={{ opacity: enter * strength }}>
            <div
              style={{
                ...box(rect),
                display: "flex",
                flexDirection: L.horizontal ? "column" : "row",
                alignItems: "center",
                justifyContent: L.horizontal ? "center" : "flex-start",
                gap: L.horizontal ? 14 : 26,
                paddingLeft: L.horizontal ? 0 : 28,
                borderRadius: 22,
                border: `${on ? 3 : 2}px solid ${color}`,
                background: alpha(on ? color : C.bg, on ? 0.12 : 0.7),
                boxShadow: on ? boxGlow(color, 0.8 + 0.3 * pulse(frame, 40)) : "none",
                transform: `scale(${on ? 0.94 + 0.06 * size + 0.03 * hump(prog(frame, t.stages[i] ?? 0, (t.stages[i] ?? 0) + 14)) : 1})`,
              }}
            >
              <div
                style={{
                  width: iconSize * 0.9,
                  height: iconSize * 0.9,
                  borderRadius: iconSize,
                  boxSizing: "border-box",
                  border: `2px solid ${color}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <CenterText
                  text={String(i + 1)}
                  size={Math.round(iconSize * 0.5)}
                  color={color}
                  weight={900}
                  mono
                />
              </div>
              <Icon name={stage.icon} size={iconSize} color={color} glow={on} strokeWidth={1.8} />
              <CenterText
                text={stage.label}
                size={fitSize(
                  stage.label,
                  L.horizontal ? rect.width - 20 : rect.width - iconSize * 2.2 - 90,
                  L.labelSize,
                )}
                color={C.text}
                weight={800}
              />
            </div>
            {on && ring < 1 && (
              <div
                style={{
                  ...box(rect),
                  borderRadius: 22,
                  border: `3px solid ${alpha(color, 1 - ring)}`,
                  transform: `scale(${1 + 0.14 * ring})`,
                }}
              />
            )}
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 警告 ----

const WARNING_COLORS = { red: C.red, ember: "#ff6a3d" } as const;

/** 四隅の括弧 */
function Brackets({ rect, color }: { rect: Rect; color: string }) {
  const len = 34;
  const corner = (x: number, y: number, sx: number, sy: number, key: string) => (
    <polyline
      key={key}
      points={`${x + sx * len},${y} ${x},${y} ${x},${y + sy * len}`}
      fill="none"
      stroke={color}
      strokeWidth={5}
      strokeLinecap="square"
    />
  );
  const { x, y, width: w, height: h } = rect;
  return (
    <svg
      width={x + w + 20}
      height={y + h + 20}
      style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}
    >
      {corner(x - 8, y - 8, 1, 1, "a")}
      {corner(x + w + 8, y - 8, -1, 1, "b")}
      {corner(x - 8, y + h + 8, 1, -1, "c")}
      {corner(x + w + 8, y + h + 8, -1, -1, "d")}
    </svg>
  );
}

export function WarningScene({ visual, area, n }: SceneProps<Warning>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = warningTiming(visual, n);
  const variant = warningVariant(visual);
  const L = warningLayout(area.width, area.height, visual.alerts.length);
  const color = WARNING_COLORS[variant.accent];
  const title = visual.title ?? "注意";
  const bannerK = springAt(frame, fps, t.banner, 8, 230);
  const bannerRing = prog(frame, t.banner, t.banner + 12, easeOut);
  // 点滅しているあいだは、ほかの項目を少し弱める
  const blinking = t.alerts.findIndex((at) => frame >= at && frame < at + t.blink);
  const focus = blinking < 0 ? 0 : 1;
  const bannerSize = Math.round(84 * L.scale);

  return (
    <Stage area={area}>
      <div
        style={{
          ...box(L.banner),
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 28,
          border: `3px solid ${color}`,
          borderRadius: 14,
          background:
            variant.frame === "stripes"
              ? `repeating-linear-gradient(135deg, ${alpha(color, 0.22)} 0px, ${alpha(color, 0.22)} 18px, ${alpha(C.bg, 0.85)} 18px, ${alpha(C.bg, 0.85)} 36px)`
              : alpha(C.bg, 0.85),
          boxShadow: boxGlow(color, 0.7 + 0.3 * pulse(frame, 36)),
          opacity: Math.min(1, bannerK * 1.4),
          transform: `scale(${0.8 + 0.2 * Math.min(1.1, bannerK)})`,
        }}
      >
        <Icon name="alert" size={bannerSize} color={color} glow strokeWidth={2.2} />
        <CenterText
          text={title}
          size={bannerSize}
          color={C.text}
          weight={900}
          glow={1}
          spacing="0.1em"
        />
      </div>
      {variant.frame === "brackets" && bannerK > 0.1 && <Brackets rect={L.banner} color={color} />}
      {bannerRing < 1 && frame >= t.banner && (
        <div
          style={{
            ...box(L.banner),
            borderRadius: 14,
            border: `3px solid ${alpha(color, 1 - bannerRing)}`,
            transform: `scale(${1 + 0.1 * bannerRing})`,
          }}
        />
      )}
      {visual.alerts.map((alert, i) => {
        const at = t.alerts[i] ?? 0;
        if (frame < at) return null;
        const rect = L.rows[i]!;
        const local = frame - at;
        const lit = blinkOn(local, t.blink);
        const blinkingNow = local < t.blink;
        const settle = springAt(frame, fps, at + t.blink, 12, 160);
        const iconSize = Math.round(rect.height * 0.5);
        const others = blinking >= 0 && blinking !== i;
        return (
          <div
            key={i}
            style={{
              ...box(rect),
              display: "flex",
              alignItems: "center",
              gap: 24,
              paddingLeft: 30,
              paddingRight: 24,
              borderRadius: 16,
              border: `3px solid ${alpha(color, blinkingNow ? (lit ? 1 : 0.25) : 0.75)}`,
              background: blinkingNow ? alpha(color, lit ? 0.38 : 0.04) : alpha(color, 0.1),
              boxShadow: blinkingNow ? (lit ? boxGlow(color, 1.5) : "none") : boxGlow(color, 0.35),
              opacity: others ? dimmedOpacity(focus) : 1,
              transform: blinkingNow ? "none" : `scale(${1 - 0.02 * Math.max(0, 1 - settle)})`,
            }}
          >
            <Icon
              name={alert.icon ?? "alert"}
              size={iconSize}
              color={lit || !blinkingNow ? color : C.muted}
              glow={lit}
              strokeWidth={2}
            />
            <CenterText
              text={alert.label}
              size={fitSize(alert.label, rect.width - iconSize - 100, Math.round(60 * L.scale))}
              color={blinkingNow && !lit ? C.muted : C.text}
              weight={800}
            />
          </div>
        );
      })}
    </Stage>
  );
}
