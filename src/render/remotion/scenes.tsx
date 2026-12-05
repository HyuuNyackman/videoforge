import { random, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import type { RenderVisual } from "../schema.js";
import { hookLayout, networkLayout, outroRing, wrapChips, type Pt } from "../scene-layout.js";
import { dimmedOpacity } from "../motion-rules.js";
import {
  FLOW_LABEL_IN,
  FLOW_LABEL_OUT,
  MERGE_TRAVEL,
  REJECT_AT,
  REJECT_MARKS,
  REJECT_REACH,
  OUTRO_TITLE_IN,
  TITLE_GLITCH_FRAMES,
  counterTiming,
  hookTiming,
  networkTiming,
  outroTiming,
} from "../scene-timing.js";
import { textWidth } from "../subtitle.js";
import { Icon } from "./icons.js";
import { C, alpha, boxGlow, flowColors, groupColors } from "./neon.js";
import { useLook } from "./palette.js";
import {
  Bloom,
  CenterText,
  Chip,
  Flow,
  easeOut,
  hump,
  lerp,
  pointOn,
  prog,
  pulse,
} from "./scene-parts.js";

type Hook = Extract<RenderVisual, { component: "hook" }>;
type Network = Extract<RenderVisual, { component: "network" }>;
type Counter = Extract<RenderVisual, { component: "counter" }>;
type Outro = Extract<RenderVisual, { component: "outro" }>;

export interface SceneProps<V> {
  visual: V;
  area: Rect;
  /** その文の長さ (フレーム)。動きの時刻はここから決まる */
  n: number;
}

/** 等幅の字の幅 (em)。半角 0.6、全角 1 */
export const monoW = (text: string): number =>
  [...text].reduce((w, ch) => w + ((ch.codePointAt(0) ?? 0) < 0x80 ? 0.6 : 1), 0);

/** 幅 `maxWidth` に収まる字の大きさ (上限 `max`) */
export const fitSize = (text: string, maxWidth: number, max: number): number =>
  Math.max(16, Math.min(max, Math.floor(maxWidth / Math.max(1, textWidth(text) * 1.04))));

export const springAt = (frame: number, fps: number, at: number, damping = 11, stiffness = 170) =>
  spring({ frame: frame - at, fps, config: { damping, stiffness, mass: 0.6 } });

export function Stage({ area, children }: { area: Rect; children: React.ReactNode }) {
  return (
    <div style={{ position: "relative", width: area.width, height: area.height }}>{children}</div>
  );
}

// ---- つかみ ----

function GlitchTitle({
  text,
  rect,
  local,
  scale,
}: {
  text: string;
  rect: { x: number; y: number; width: number; height: number };
  local: number;
  scale: number;
}) {
  const look = useLook();
  if (local < 0) return null;
  const frame = local;
  // 題のグリッチは、出るときの 1 回だけ。そのあとは動かさない
  const glitching = local < TITLE_GLITCH_FRAMES;
  const r = (seed: string) => random(`${seed}-${frame}`);
  // 題の字は太いので、英数字は 0.75 em、そのほかは 1.05 em として、枠に収まる大きさにする
  const em = [...text].reduce((w, ch) => w + ((ch.codePointAt(0) ?? 0) < 0x80 ? 0.75 : 1.05), 0);
  const size = Math.max(
    40,
    Math.min(210 * scale, Math.floor((rect.width - 100) / Math.max(1, em))),
  );
  const split = glitching ? 8 + r("s") * 24 : 4;
  const breathe = glitching ? 0.5 + 0.5 * Math.sin(local / 7) : 0.5;
  const show = local < TITLE_GLITCH_FRAMES ? (r("v") > 0.35 ? 1 : 0.15) : 1;
  const bands = glitching
    ? [0, 1, 2].map((i) => ({
        top: r(`b${i}`) * 80 + 5,
        h: 8 + r(`h${i}`) * 22,
        dx: (r(`d${i}`) - 0.5) * 70,
      }))
    : [];
  const layer = (color: string, dx: number, extra?: React.CSSProperties) => (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `translateX(${dx}px)`,
        ...extra,
      }}
    >
      <CenterText text={text} size={size} color={color} weight={900} spacing="0.02em" />
    </div>
  );
  return (
    <div
      style={{
        position: "absolute",
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        opacity: show,
        boxSizing: "border-box",
        border: `3px solid ${alpha(look.main, 0.7 + 0.3 * breathe)}`,
        background: alpha(C.bg, 0.82),
        boxShadow: `0 0 ${50 + 40 * breathe}px ${alpha(look.main, 0.45)}, inset 0 0 40px ${alpha(look.sub, 0.2)}`,
        overflow: "hidden",
      }}
    >
      <Bloom
        at={{ x: rect.width / 2, y: rect.height / 2 }}
        radius={rect.width * 0.55}
        color={look.main}
        strength={0.35 + 0.15 * breathe}
      />
      {layer(look.sub, split, { mixBlendMode: "screen" })}
      {layer(look.main, -split, { mixBlendMode: "screen" })}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <CenterText
          text={text}
          size={size}
          color={C.text}
          weight={900}
          spacing="0.02em"
          glow={1.8 + 0.5 * breathe}
        />
      </div>
      {bands.map((b, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            clipPath: `inset(${b.top}% 0 ${100 - b.top - b.h}% 0)`,
            transform: `translateX(${b.dx}px)`,
          }}
        >
          <CenterText text={text} size={size} color={C.text} weight={900} glow={0.8} />
        </div>
      ))}
    </div>
  );
}

export function Tile({
  rect,
  icon,
  label,
  color,
  iconSize,
  labelSize,
  layout,
  glow = 0,
  opacity = 1,
}: {
  rect: Rect;
  icon: string;
  label: string;
  color: string;
  iconSize: number;
  labelSize: number;
  layout: "column" | "row";
  glow?: number;
  opacity?: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        boxSizing: "border-box",
        border: `2px solid ${color}`,
        borderRadius: 20,
        background: alpha(C.bg, 0.7),
        boxShadow: boxGlow(color, 0.4 + glow),
        display: "flex",
        flexDirection: layout,
        alignItems: "center",
        justifyContent: "center",
        gap: layout === "column" ? 12 : 22,
        opacity,
      }}
    >
      <Icon name={icon} size={iconSize} color={color} glow={glow > 0.3} strokeWidth={1.8} />
      <CenterText text={label} size={labelSize} color={C.text} weight={700} />
    </div>
  );
}

export function HookScene({ visual, area }: SceneProps<Hook>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = hookTiming();
  // 補助は 1 つだけ。題が無いとき (描画の入力を作るときに題材の名前を入れる) でも、題と補助は重ならない
  const support = visual.lit[0];
  const L = hookLayout(area.width, area.height, support !== undefined);
  const enter = prog(frame, 0, 8);
  // 題が出たら題が主役。補助は、題が出てから灯る
  const k = Math.min(1, springAt(frame, fps, t.support, 9, 190));
  const flash = hump(prog(frame, t.support - 2, t.support + 14));
  return (
    <Stage area={area}>
      <GlitchTitle
        text={visual.title ?? support?.label ?? ""}
        rect={L.title}
        local={frame - t.title}
        scale={Math.max(L.scale, 0.6) * 1.25}
      />
      {L.support !== null && support !== undefined && (
        <Tile
          rect={L.support}
          icon={support.icon}
          label={support.label}
          color={k > 0.05 ? look.main : C.muted}
          iconSize={Math.round(L.support.height * 0.46)}
          labelSize={fitSize(support.label, L.support.width - L.support.height - 60, 46 * L.scale)}
          layout="row"
          glow={k * (0.4 + flash * 0.8)}
          opacity={enter * (0.28 + 0.72 * k)}
        />
      )}
    </Stage>
  );
}

// ---- つながりと通信 ----

const LABEL_FONT = 32;

export function NetworkScene({ visual, area, n }: SceneProps<Network>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const flows = flowColors(look);
  const groups = groupColors(look);
  const t = networkTiming(visual, n);
  const labelWidth = Math.max(
    ...visual.nodes.map((node) => textWidth(node.label) * LABEL_FONT * 1.04),
  );
  const L = networkLayout(area.width, area.height, visual.nodes.length, labelWidth, LABEL_FONT);
  const pos = (k: number): Pt => L.nodes[k] ?? L.nodes[0]!;
  const colorOf = (k: number): string =>
    k === 0 && visual.nodes[0]?.group === undefined
      ? look.main
      : (groups[visual.nodes[k]?.group ?? 0] ?? look.main);
  const reverse = (j: number): boolean =>
    visual.flows.some(
      (o, q) => q !== j && o.from === visual.flows[j]!.to && o.to === visual.flows[j]!.from,
    );

  // 節点に粒が届いた瞬間の光
  const flash = (node: number): number => {
    let best = 0;
    visual.flows.forEach((flow, j) => {
      if (flow.to !== node || j === t.rejectFlow) return;
      for (let p = 0; p < (t.particles[j] ?? 0); p++) {
        const at = (t.flowStart[j] ?? 0) + p * t.particleGap + t.travel;
        best = Math.max(best, hump(prog(frame, at - 3, at + 10)));
      }
    });
    return best;
  };
  const mergeK = t.merge === undefined ? 0 : prog(frame, t.merge, t.merge + 22, easeOut);
  // 弾かれるのは、粒を送った側の節点 (外れた結果を出したもの)
  const rejectTarget = t.rejectFlow >= 0 ? visual.flows[t.rejectFlow]!.from : -1;
  // 弾かれるたびに、× が付いて揺れる。いちばん新しい跳ね返りから数える
  const lastReject = t.rejects
    .slice(0, REJECT_MARKS)
    .filter((at) => at <= frame)
    .pop();
  const rejectK = lastReject === undefined ? 0 : springAt(frame, fps, lastReject, 8, 260);
  const rejectOut = lastReject === undefined ? 1 : prog(frame, lastReject + 12, lastReject + 26);
  // 弾かれる動きが主役のあいだは、弾かれる節点以外を少し弱める
  const rejectFocus =
    lastReject === undefined ? 0 : prog(frame, lastReject, lastReject + 4) * (1 - rejectOut);

  return (
    <Stage area={area}>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {visual.nodes.map((_, k) => {
          if (k === 0) return null;
          const draw = prog(frame, (t.nodes[k] ?? 0) - 2, (t.nodes[k] ?? 0) + 14, easeOut);
          const end = { x: lerp(pos(0).x, pos(k).x, draw), y: lerp(pos(0).y, pos(k).y, draw) };
          return (
            <line
              key={`s${k}`}
              x1={pos(0).x}
              y1={pos(0).y}
              x2={end.x}
              y2={end.y}
              stroke={alpha(colorOf(k), 0.32)}
              strokeWidth={2.5}
            />
          );
        })}
        {visual.flows.map((flow, j) => {
          if (flow.from === 0 || flow.to === 0) return null;
          const draw = prog(frame, (t.flowStart[j] ?? 0) - 6, t.flowStart[j] ?? 0, easeOut);
          const a = pos(flow.from);
          const b = pos(flow.to);
          return (
            <line
              key={`e${j}`}
              x1={a.x}
              y1={a.y}
              x2={lerp(a.x, b.x, draw)}
              y2={lerp(a.y, b.y, draw)}
              stroke={alpha(C.muted, 0.35)}
              strokeWidth={2}
              strokeDasharray="8 8"
            />
          );
        })}
        {visual.flows.map((flow, j) => {
          const rejected = j === t.rejectFlow;
          const color = rejected ? C.red : flows[flow.kind ?? "data"];
          return (
            <Flow
              key={`f${j}`}
              frame={frame}
              from={pos(flow.from)}
              to={pos(flow.to)}
              color={color}
              start={t.flowStart[j] ?? 0}
              travel={t.travel}
              count={t.particles[j] ?? 1}
              gap={t.particleGap}
              size={7}
              {...(rejected ? { bounce: { reach: REJECT_REACH, at: REJECT_AT } } : {})}
            />
          );
        })}
        {t.mergeStart !== undefined &&
          visual.nodes.map((_, k) =>
            k === 0 ? null : (
              <Flow
                key={`m${k}`}
                frame={frame}
                from={pos(k)}
                to={pos(0)}
                color={C.green}
                start={t.mergeStart!}
                travel={MERGE_TRAVEL}
                count={1}
                gap={0}
                size={9}
              />
            ),
          )}
        {t.merge !== undefined && mergeK > 0 && mergeK < 1 && (
          <circle
            cx={pos(0).x}
            cy={pos(0).y}
            r={L.radius * (1 + 1.6 * mergeK)}
            fill="none"
            stroke={C.green}
            strokeWidth={4}
            opacity={1 - mergeK}
          />
        )}
      </svg>

      {visual.flows.map((flow, j) => {
        if (flow.label === undefined) return null;
        const mid = pointOn(pos(flow.from), pos(flow.to), 0.5, reverse(j) ? 26 : 0);
        const size = 26;
        const w = Math.ceil(monoW(flow.label) * size + 36);
        const rejected = j === t.rejectFlow;
        const color = rejected ? C.red : flows[flow.kind ?? "data"];
        // ラベルは、粒が届き、弾く動きが終わるまで出し、まとめて消す
        const at = t.flowStart[j] ?? 0;
        const k =
          prog(frame, at, at + FLOW_LABEL_IN) *
          (1 - prog(frame, t.labelOut, t.labelOut + FLOW_LABEL_OUT));
        return (
          <div
            key={`l${j}`}
            style={{ position: "absolute", left: mid.x - w / 2, top: mid.y - 22, opacity: k }}
          >
            <Chip text={flow.label} width={w} height={44} size={size} color={color} />
          </div>
        );
      })}

      {visual.nodes.map((node, k) => {
        const appear = Math.min(1, springAt(frame, fps, t.nodes[k] ?? 0, 12, 150));
        if (appear <= 0.01) return null;
        const f = flash(k);
        const isCenter = k === 0;
        const merged = isCenter && t.merge !== undefined && frame >= t.merge;
        const color = merged ? C.green : colorOf(k);
        const p = pos(k);
        const r = L.radius * (isCenter ? 1.12 : 1);
        const shake =
          k === rejectTarget && lastReject !== undefined && rejectOut < 1
            ? Math.sin(frame * 2.6) * 7 * (1 - rejectOut)
            : 0;
        const labelW = Math.ceil(textWidth(node.label) * LABEL_FONT * 1.04) + 8;
        return (
          <div
            key={k}
            style={{
              opacity: appear * (k === rejectTarget ? 1 : dimmedOpacity(rejectFocus)),
              transform: `translateX(${shake}px)`,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: p.x - r,
                top: p.y - r,
                width: r * 2,
                height: r * 2,
                transform: `scale(${0.6 + 0.4 * appear})`,
                borderRadius: r,
                boxSizing: "border-box",
                border: `3px solid ${alpha(color, 0.65 + 0.35 * f)}`,
                background: alpha(C.bg, 0.85),
                boxShadow: `0 0 ${22 + 36 * f + 8 * pulse(frame, 50, k * 9)}px ${alpha(color, 0.45)}, inset 0 0 18px ${alpha(color, 0.22)}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name={node.icon}
                size={L.iconSize * (isCenter ? 1.1 : 1)}
                color={color}
                glow
                strokeWidth={1.7}
              />
            </div>
            <div
              style={{
                position: "absolute",
                left: p.x - labelW / 2,
                top: p.y + r + 6,
                width: labelW,
                height: LABEL_FONT * 1.5,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CenterText text={node.label} size={LABEL_FONT} color={C.text} />
            </div>
            {k === rejectTarget && rejectK > 0.01 && rejectOut < 1 && (
              <div
                style={{
                  position: "absolute",
                  left: p.x - L.radius,
                  top: p.y - L.radius,
                  transform: `scale(${rejectK})`,
                  opacity: 1 - rejectOut,
                }}
              >
                <Icon name="x" size={L.radius * 2} color={C.red} glow strokeWidth={2.6} />
              </div>
            )}
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 数字 ----

/** 数を表示用の文字にする (3 桁区切り、小数は 2 桁まで) */
export function formatCount(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function CounterScene({ visual, area, n }: SceneProps<Counter>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = counterTiming(visual, n);
  const finalText = formatCount(visual.value);
  const decimals = (finalText.split(".")[1] ?? "").length;
  const k = prog(frame, t.countStart, t.countEnd, easeOut);
  const shown = (visual.value * k).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const done = k >= 1;
  const padX = 36;
  const fontSize = Math.min(
    230,
    Math.floor((area.width - padX * 2 - 8) / Math.max(1, monoW(finalText))),
  );
  const boxH = Math.round(fontSize * 1.2 + 56);
  const unitSize = visual.unit === "" ? 0 : fitSize(visual.unit, area.width - 20, 64);
  const unitH = unitSize === 0 ? 0 : Math.round(unitSize * 1.5);
  const chipSize = 40;
  const chipH = 76;
  const chipW = visual.chips.map((c) => Math.ceil(monoW(c) * chipSize + 64));
  const place = wrapChips(chipW, area.width, 22);
  const chipRows = place.reduce((m, p) => Math.max(m, p.row + 1), 0);
  const chipsH = chipRows === 0 ? 0 : chipRows * chipH + (chipRows - 1) * 22;
  const gap = 34;
  const total = boxH + (unitH === 0 ? 0 : gap + unitH) + (chipsH === 0 ? 0 : gap + chipsH);
  const top = Math.max(0, (area.height - total) / 2);
  const enter = prog(frame, 0, 8);
  return (
    <Stage area={area}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top,
          width: area.width,
          height: boxH,
          boxSizing: "border-box",
          border: `2px solid ${alpha(look.main, 0.5)}`,
          background: alpha(C.bg, 0.75),
          boxShadow: `0 0 36px ${alpha(look.main, 0.2)}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: enter,
        }}
      >
        <div
          style={{
            width: monoW(finalText) * fontSize,
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <CenterText
            text={shown}
            size={fontSize}
            color={done ? C.yellow : C.text}
            weight={500}
            mono
            glow={1.2}
            style={{ fontVariantNumeric: "tabular-nums", textAlign: "right" }}
          />
        </div>
      </div>
      {unitSize > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: top + boxH + gap,
            width: area.width,
            height: unitH,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: enter,
          }}
        >
          <CenterText
            text={visual.unit}
            size={unitSize}
            color={C.text}
            weight={800}
            glow={0.6}
            spacing="0.08em"
          />
        </div>
      )}
      {visual.chips.map((chip, i) => {
        const p = place[i]!;
        const pop = Math.min(1, springAt(frame, fps, t.chips[i] ?? 0, 10, 180));
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x,
              top: top + boxH + (unitH === 0 ? 0 : gap + unitH) + gap + p.row * (chipH + 22),
              transform: `scale(${0.6 + 0.4 * pop})`,
            }}
          >
            <Chip
              text={chip}
              width={chipW[i]!}
              height={chipH}
              size={chipSize}
              color={look.main}
              opacity={pop}
            />
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 締め ----

const RING_ICONS = ["laptop", "monitor", "smartphone", "cpu"] as const;

/**
 * 締め: 中央に文の箱は出さない。題材の背景の模様 (動画の背景が強まる) の中に、冒頭の題の言葉を小さく戻す。
 * つながりが主題のとき (`ring`) だけ、周りの節点の輪を灯す。
 */
export function OutroScene({ visual, area, n }: SceneProps<Outro>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = outroTiming(n, visual.ring === true);
  const ring = outroRing(area.width, area.height, t.lit.length);
  const center: Pt = { x: area.width / 2, y: area.height / 2 };
  const text = visual.title ?? "";
  const show = prog(frame, t.title, t.title + OUTRO_TITLE_IN, easeOut);
  const size = fitSize(text, area.width - 120, 104);
  return (
    <Stage area={area}>
      {t.lit.length > 0 && (
        <>
          <svg
            width={area.width}
            height={area.height}
            style={{ position: "absolute", left: 0, top: 0 }}
          >
            {ring.map((p, i) => {
              const at = t.lit[i] ?? 0;
              const draw = prog(frame, at, at + 14, easeOut);
              const end = pointOn(p, center, draw);
              return (
                <g key={i}>
                  <line
                    x1={p.x}
                    y1={p.y}
                    x2={end.x}
                    y2={end.y}
                    stroke={alpha(look.main, 0.3)}
                    strokeWidth={2}
                  />
                  <Flow
                    frame={frame}
                    from={p}
                    to={center}
                    color={look.main}
                    start={at + 14 + (i % 4) * 6}
                    travel={44}
                    count={3}
                    gap={16}
                    size={5}
                  />
                </g>
              );
            })}
          </svg>
          {ring.map((p, i) => {
            const k = Math.min(1, springAt(frame, fps, t.lit[i] ?? 0, 9, 190));
            const flash = hump(prog(frame, (t.lit[i] ?? 0) - 1, (t.lit[i] ?? 0) + 12));
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: p.x - 34,
                  top: p.y - 34,
                  width: 68,
                  height: 68,
                  borderRadius: 34,
                  boxSizing: "border-box",
                  border: `2px solid ${alpha(look.main, 0.3 + 0.7 * k)}`,
                  background: alpha(C.bg, 0.85),
                  boxShadow: `0 0 ${10 + 26 * flash}px ${alpha(look.main, 0.5 * k)}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transform: `scale(${0.5 + 0.5 * k})`,
                  opacity: 0.25 + 0.75 * k,
                }}
              >
                <Icon
                  name={RING_ICONS[i % RING_ICONS.length]!}
                  size={36}
                  color={look.main}
                  strokeWidth={1.8}
                />
              </div>
            );
          })}
        </>
      )}
      {text !== "" && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: center.y - size,
            width: area.width,
            height: size * 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: show,
            transform: `translateY(${(1 - show) * 14}px)`,
          }}
        >
          <CenterText text={text} size={size} color={look.main} weight={900} glow={1.1} />
        </div>
      )}
      {text !== "" && (
        <div
          style={{
            position: "absolute",
            left: center.x - 70,
            top: center.y + size * 0.9,
            width: 140,
            height: 6,
            borderRadius: 3,
            background: look.main,
            boxShadow: `0 0 18px ${alpha(look.main, 0.8)}`,
            opacity: show,
            transform: `scaleX(${show})`,
          }}
        />
      )}
    </Stage>
  );
}
