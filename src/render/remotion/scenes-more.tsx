import { useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import { dimmedOpacity } from "../motion-rules.js";
import type { RenderVisual } from "../schema.js";
import {
  beforeAfterLayout,
  browserLayout,
  chartLayout,
  snippetLayout,
  stackLayout,
  timelineLayout,
} from "../scene-layout.js";
import {
  TYPE_FRAMES,
  activePoint,
  activeFlip,
  beforeAfterTiming,
  browserTiming,
  chartPeak,
  chartTiming,
  snippetTiming,
  stackFocus,
  stackTiming,
  timelineTiming,
} from "../scene-timing.js";
import {
  browserVariant,
  chartVariant,
  snippetVariant,
  stackVariant,
  timelineVariant,
} from "../scene-variants.js";
import { Icon } from "./icons.js";
import { C, alpha, boxGlow } from "./neon.js";
import { useLook } from "./palette.js";
import { CenterText, easeOut, hump, lerp, prog } from "./scene-parts.js";
import { Stage, fitSize, formatCount, springAt, type SceneProps } from "./scenes.js";
import { MONO_FAMILY } from "./style.js";

// 場面の型の第 2 弾。動きの時刻は `scene-timing.ts`、配置は `scene-layout.ts`。
// 色は、動画の主色と補助 (`useLook`) と、意味のある色だけ: 良い・成功 = 緑、強調 = 黄。
// 語は画面の部品に入れる (字幕の帯は出さない)。

type Chart = Extract<RenderVisual, { component: "chart" }>;
type Snippet = Extract<RenderVisual, { component: "snippet" }>;
type Stack = Extract<RenderVisual, { component: "stack" }>;
type Timeline = Extract<RenderVisual, { component: "timeline" }>;
type BeforeAfter = Extract<RenderVisual, { component: "beforeafter" }>;
type Browser = Extract<RenderVisual, { component: "browser" }>;

const box = (rect: Rect): React.CSSProperties => ({
  position: "absolute",
  left: rect.x,
  top: rect.y,
  width: rect.width,
  height: rect.height,
  boxSizing: "border-box",
});

const centered: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

// ---- グラフ ----

export function ChartScene({ visual, area, n }: SceneProps<Chart>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = chartTiming(visual, n);
  const { orientation } = chartVariant(visual);
  const L = chartLayout(area.width, area.height, visual.bars.length, orientation);
  const max = Math.max(...visual.bars.map((bar) => bar.value), 1e-9);
  const peak = chartPeak(visual);
  const peakAt = t.peak ?? Number.POSITIVE_INFINITY;
  const reached = frame >= peakAt;
  const peakK = reached ? Math.min(1.1, springAt(frame, fps, peakAt, 9, 200)) : 0;
  const peakFlash = reached ? hump(prog(frame, peakAt - 2, peakAt + 16)) : 0;
  const vertical = orientation === "vertical";
  return (
    <Stage area={area}>
      {visual.bars.map((bar, i) => {
        const slot = L.slots[i]!;
        const grow = prog(frame, t.bars[i] ?? 0, (t.bars[i] ?? 0) + 14, easeOut);
        const ratio = Math.max(0.05, bar.value / max) * grow;
        const isPeak = i === peak;
        const lit = isPeak ? Math.min(1, peakK) : 0;
        const marked = isPeak && reached;
        const color = marked ? C.yellow : look.main;
        const weak = reached && !isPeak ? dimmedOpacity(1) : 1;
        const shown = `${formatCount(bar.value * grow)}${visual.unit}`;
        const full = `${formatCount(bar.value)}${visual.unit}`;
        const size = fitSize(full, vertical ? slot.width + 40 : 140, vertical ? 44 : 40);
        const fill: Rect = vertical
          ? {
              x: slot.x,
              y: slot.y + slot.height * (1 - ratio),
              width: slot.width,
              height: slot.height * ratio,
            }
          : {
              x: slot.x,
              y: slot.y + slot.height * 0.15,
              width: slot.width * ratio,
              height: slot.height * 0.7,
            };
        const boost = isPeak ? 1 + 0.06 * (peakK - 1) * 4 : 1;
        return (
          <div key={i} style={{ opacity: weak }}>
            <div
              style={{
                ...box(fill),
                borderRadius: 14,
                background: `linear-gradient(${vertical ? "0deg" : "90deg"}, ${alpha(color, 0.3)}, ${alpha(color, 0.85)})`,
                border: `2px solid ${color}`,
                boxShadow: boxGlow(color, 0.4 + 0.9 * lit * (0.5 + peakFlash)),
                transform: `scale(${vertical ? 1 : 1}, ${boost > 1 ? boost : 1})`,
                opacity: grow > 0 ? 1 : 0,
              }}
            />
            <div
              style={{
                position: "absolute",
                left: vertical ? slot.x - 20 : fill.x + fill.width + 14,
                top: vertical ? fill.y - size * 1.5 : slot.y,
                width: vertical ? slot.width + 40 : 150,
                height: vertical ? size * 1.4 : slot.height,
                ...centered,
                justifyContent: vertical ? "center" : "flex-start",
                opacity: grow > 0.1 ? 1 : 0,
              }}
            >
              <CenterText
                text={shown}
                size={size}
                color={marked ? C.yellow : C.text}
                weight={900}
                mono
                glow={marked ? 0.7 : 0.3}
              />
            </div>
            <div
              style={{
                ...box(L.labels[i]!),
                ...centered,
                opacity: grow > 0 ? 1 : 0,
                justifyContent: vertical ? "center" : "flex-end",
                paddingRight: vertical ? 0 : 12,
              }}
            >
              <CenterText
                text={bar.label}
                size={fitSize(bar.label, L.labels[i]!.width, 38)}
                color={C.muted}
                weight={800}
              />
            </div>
          </div>
        );
      })}
    </Stage>
  );
}

// ---- コード ----

/** 行の色分け: コメントは灰、文字列は補助の色、そのほかは白 */
function tint(line: string, look: { sub: string }): { text: string; color: string }[] {
  const comment = line.search(/(^|\s)(#|\/\/)/u);
  const body = comment < 0 ? line : line.slice(0, comment);
  const rest = comment < 0 ? "" : line.slice(comment);
  const parts: { text: string; color: string }[] = [];
  for (const piece of body.split(/("[^"]*"|'[^']*')/u)) {
    if (piece === "") continue;
    parts.push({ text: piece, color: /^["']/u.test(piece) ? look.sub : C.text });
  }
  if (rest !== "") parts.push({ text: rest, color: C.muted });
  return parts;
}

export function SnippetScene({ visual, area, n }: SceneProps<Snippet>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = snippetTiming(visual, n);
  const { cursor } = snippetVariant(visual);
  const L = snippetLayout(area.width, area.height, visual.lines);
  const marks = visual.marks ?? [];
  const marking = t.marks.some((at) => frame >= at);
  const typing = visual.lines.findIndex(
    (_, i) => frame >= (t.lines[i] ?? 0) && frame < (t.lines[i] ?? 0) + TYPE_FRAMES,
  );
  const lastTyped = visual.lines.reduce(
    (best, _, i) => (frame >= (t.lines[i] ?? 0) ? i : best),
    -1,
  );
  const cursorLine = typing >= 0 ? typing : lastTyped;
  const blink = Math.floor(frame / 8) % 2 === 0;
  const enter = prog(frame, 0, 8);
  return (
    <Stage area={area}>
      <div
        style={{
          ...box(L.panel),
          borderRadius: 20,
          border: `2px solid ${alpha(look.main, 0.6)}`,
          background: alpha(C.bg, 0.88),
          boxShadow: boxGlow(look.main, 0.5),
          opacity: enter,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: L.barH,
            ...centered,
            justifyContent: "flex-start",
            gap: 12,
            paddingLeft: 26,
            background: alpha(look.main, 0.1),
            borderBottom: `1px solid ${alpha(look.main, 0.3)}`,
          }}
        >
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              style={{ width: 18, height: 18, borderRadius: 9, background: alpha(look.main, 0.35) }}
            />
          ))}
          {visual.lang !== undefined && (
            <div style={{ marginLeft: "auto", marginRight: 28 }}>
              <CenterText text={visual.lang} size={30} color={look.main} weight={700} mono />
            </div>
          )}
        </div>
      </div>
      {visual.lines.map((line, i) => {
        const at = t.lines[i] ?? 0;
        if (frame < at) return null;
        const chars = [...line];
        const shown = Math.ceil(chars.length * prog(frame, at, at + TYPE_FRAMES));
        const text = chars.slice(0, shown).join("");
        const mi = marks.indexOf(i);
        const markAt = mi >= 0 ? t.marks[mi] : undefined;
        const lit = markAt === undefined ? 0 : Math.min(1.1, springAt(frame, fps, markAt, 10, 190));
        const pulse = markAt === undefined ? 0 : hump(prog(frame, markAt - 2, markAt + 14));
        const dim = marking && markAt === undefined ? dimmedOpacity(1) : 1;
        const y = L.firstY + i * L.lineH;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: 0,
              top: y,
              width: area.width,
              height: L.lineH,
              opacity: dim,
            }}
          >
            {lit > 0 && (
              <div
                style={{
                  position: "absolute",
                  left: 14,
                  right: 14,
                  top: 0,
                  height: L.lineH,
                  borderRadius: 10,
                  background: alpha(C.yellow, 0.16 + 0.14 * pulse),
                  borderLeft: `6px solid ${C.yellow}`,
                  boxShadow: `0 0 ${14 + 24 * pulse}px ${alpha(C.yellow, 0.4)}`,
                  transform: `scaleX(${Math.min(1, lit)})`,
                  transformOrigin: "left",
                }}
              />
            )}
            <div
              style={{
                position: "absolute",
                left: L.padX + 14,
                top: 0,
                height: L.lineH,
                ...centered,
                fontFamily: MONO_FAMILY,
                fontSize: L.fontSize,
                whiteSpace: "pre",
              }}
            >
              {tint(text, look).map((part, k) => {
                return (
                  <span key={k} style={{ color: part.color, fontWeight: 600 }}>
                    {part.text}
                  </span>
                );
              })}
              {i === cursorLine && blink && (
                <span
                  style={{
                    display: "inline-block",
                    width: cursor === "block" ? L.fontSize * 0.55 : 5,
                    height: L.fontSize * 1.1,
                    marginLeft: 3,
                    background: look.main,
                    boxShadow: `0 0 12px ${look.main}`,
                  }}
                />
              )}
            </div>
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 積み重ね ----

export function StackScene({ visual, area, n }: SceneProps<Stack>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = stackTiming(visual, n);
  const { entry } = stackVariant(visual);
  const L = stackLayout(area.width, area.height, visual.layers.length);
  const focus = stackFocus(visual);
  const focusing = frame >= t.focus;
  const newest = visual.layers.reduce((best, _, i) => (frame >= (t.layers[i] ?? 0) ? i : best), -1);
  const active = focusing ? focus : newest;
  const ring = prog(frame, t.focus, t.focus + 14, easeOut);
  return (
    <Stage area={area}>
      {visual.layers.map((layer, i) => {
        const rect = L.layers[i]!;
        const at = t.layers[i] ?? 0;
        const k = springAt(frame, fps, at, 11, 170);
        if (frame < at) return null;
        const on = i === active;
        const color = on && focusing ? C.yellow : on ? look.main : look.sub;
        const off = (1 - Math.min(1, k)) * (entry === "drop" ? -260 : i % 2 === 0 ? -240 : 240);
        const dx = entry === "drop" ? 0 : off;
        const dy = entry === "drop" ? off : 0;
        const iconSize = Math.round(rect.height * 0.5);
        return (
          <div
            key={i}
            style={{
              opacity: Math.min(1, k * 2) * (on ? 1 : 0.62),
              transform: `translate(${dx}px, ${dy}px)`,
            }}
          >
            <div
              style={{
                ...box(rect),
                ...centered,
                gap: 28,
                borderRadius: 18,
                border: `2px solid ${color}`,
                background: alpha(color, on ? 0.16 : 0.07),
                boxShadow: on ? boxGlow(color, 0.9) : "none",
              }}
            >
              <Icon name={layer.icon} size={iconSize} color={color} glow={on} strokeWidth={1.8} />
              <CenterText
                text={layer.label}
                size={fitSize(
                  layer.label,
                  rect.width - iconSize - 120,
                  Math.round(rect.height * 0.46),
                )}
                color={C.text}
                weight={800}
              />
            </div>
            {on && focusing && ring < 1 && (
              <div
                style={{
                  ...box(rect),
                  borderRadius: 18,
                  border: `3px solid ${alpha(C.yellow, 1 - ring)}`,
                  transform: `scale(${1 + 0.1 * ring})`,
                }}
              />
            )}
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 年表 ----

export function TimelineScene({ visual, area, n }: SceneProps<Timeline>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = timelineTiming(visual, n);
  const { side } = timelineVariant(visual);
  const L = timelineLayout(area.width, area.height, visual.points.length, side === "alternate");
  const active = activePoint(t, frame);
  // 線は、今の点まで伸びる
  const lineEnd = visual.points.reduce((end, _, i) => {
    if (i === 0) return L.line.y0;
    const from = t.points[i - 1] ?? 0;
    const to = t.points[i] ?? 0;
    return frame >= from
      ? lerp(L.dots[i - 1]!.y, L.dots[i]!.y, prog(frame, from, to, easeOut))
      : end;
  }, L.line.y0);
  return (
    <Stage area={area}>
      <svg
        width={area.width}
        height={area.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        <line
          x1={L.line.x}
          y1={L.line.y0}
          x2={L.line.x}
          y2={L.line.y1}
          stroke={alpha(C.muted, 0.25)}
          strokeWidth={4}
          strokeDasharray="4 10"
        />
        <line
          x1={L.line.x}
          y1={L.line.y0}
          x2={L.line.x}
          y2={Math.min(L.line.y1, lineEnd)}
          stroke={alpha(look.main, 0.8)}
          strokeWidth={6}
          strokeLinecap="round"
        />
      </svg>
      {visual.points.map((point, i) => {
        const at = t.points[i] ?? 0;
        const k = Math.min(1.12, springAt(frame, fps, at, 9, 200));
        if (frame < at - 2) return null;
        const on = i === active;
        const d = L.dots[i]!;
        const r = on ? 22 : 15;
        const text = L.texts[i]!;
        const ring = prog(frame, at, at + 14, easeOut);
        return (
          <div key={i}>
            {on && ring < 1 && (
              <div
                style={{
                  position: "absolute",
                  left: d.x - 30 - 40 * ring,
                  top: d.y - 30 - 40 * ring,
                  width: 60 + 80 * ring,
                  height: 60 + 80 * ring,
                  borderRadius: 100,
                  border: `3px solid ${alpha(look.main, 1 - ring)}`,
                }}
              />
            )}
            <div
              style={{
                position: "absolute",
                left: d.x - r,
                top: d.y - r,
                width: r * 2,
                height: r * 2,
                borderRadius: r,
                background: on ? C.text : look.main,
                border: `3px solid ${look.main}`,
                boxShadow: on ? `0 0 28px ${look.main}` : "none",
                transform: `scale(${Math.min(1, k) * (1 + 0.15 * (k - 1))})`,
                boxSizing: "border-box",
              }}
            />
            <div
              style={{
                ...box(text.rect),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: text.align === "left" ? "flex-start" : "flex-end",
                gap: 4,
                opacity: Math.min(1, k) * (on ? 1 : 0.6),
              }}
            >
              <CenterText
                text={point.when}
                size={Math.round(34 * L.scale)}
                color={look.main}
                weight={800}
                mono
              />
              <CenterText
                text={point.label}
                size={fitSize(point.label, text.rect.width, Math.round(64 * L.scale))}
                color={C.text}
                weight={900}
                glow={on ? 0.5 : 0}
              />
            </div>
          </div>
        );
      })}
    </Stage>
  );
}

// ---- 前と後 ----

/** 前と後の表。前を読んでいる間は前だけを出し、後を語るときに、行ごとに順に後へ切り替わる */
export function BeforeAfterScene({ visual, area, n }: SceneProps<BeforeAfter>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = beforeAfterTiming(visual, n);
  const L = beforeAfterLayout(area.width, area.height, visual.rows.length);
  const enter = Math.min(1, springAt(frame, fps, t.rows[0] ?? 0, 12, 160));
  const flipping = activeFlip(t, frame);
  const labelSize = Math.round(34 * L.scale);
  const chipSize = Math.round(30 * L.scale);
  const chipW = Math.round(70 * L.scale);
  const pad = Math.round(28 * L.scale);
  // 値の大きさは、全行で同じにそろえる (前と後の字の大きさも同じ)。いちばん長い値が収まる大きさ
  const valueW = L.rows[0]!.width - L.labelWidth - chipW - pad * 3;
  const valueSize = Math.min(
    ...visual.rows.flatMap((row) => [
      fitSize(row.before, valueW, Math.round(64 * L.scale)),
      fitSize(row.after, valueW, Math.round(64 * L.scale)),
    ]),
  );
  return (
    <Stage area={area}>
      <div
        style={{
          ...box(L.screen),
          borderRadius: 22,
          border: `2px solid ${alpha(look.main, 0.5)}`,
          background: alpha(C.bg, 0.85),
          opacity: enter,
        }}
      />
      <div
        style={{
          ...box(L.head),
          ...centered,
          gap: 24,
          opacity: enter,
          borderBottom: `2px solid ${alpha(look.main, 0.5)}`,
        }}
      >
        {visual.title !== undefined && (
          <CenterText
            text={visual.title}
            size={Math.round(48 * L.scale)}
            color={C.text}
            weight={800}
          />
        )}
        <CenterText text="前 → 後" size={Math.round(40 * L.scale)} color={C.muted} weight={800} />
      </div>
      {visual.rows.map((row, i) => {
        const rect = L.rows[i]!;
        const changed = row.before !== row.after;
        const at = t.rows[i] ?? 0;
        const rowIn = Math.min(1, springAt(frame, fps, at, 12, 170));
        const flipAt = t.flips[i] ?? 0;
        const p = changed ? prog(frame, flipAt, flipAt + 12, easeOut) : 0;
        const flash = changed ? hump(prog(frame, flipAt - 2, flipAt + 16)) : 0;
        const now = flipping === i && changed;
        // 切り替わる行が主役。ほかの行は少し弱める (切り替えが始まってから)
        const dim = flipping >= 0 && !now ? dimmedOpacity(1) : 1;
        const done = p >= 1;
        const accent = done ? C.green : p > 0 ? C.green : C.muted;
        const valueStyle: React.CSSProperties = {
          position: "absolute",
          left: L.labelWidth + pad * 2 + chipW,
          top: 0,
          width: valueW,
          height: rect.height,
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-start",
        };
        return (
          <div
            key={i}
            style={{
              ...box(rect),
              opacity: rowIn * dim,
              borderRadius: 16,
              border: `2px solid ${now ? C.green : alpha(look.main, 0.35)}`,
              background: alpha(now ? C.green : C.bg, now ? 0.1 + 0.1 * flash : 0.6),
              boxShadow: now ? boxGlow(C.green, 0.5 + flash) : "none",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: pad,
                top: 0,
                width: L.labelWidth - pad,
                height: rect.height,
                display: "flex",
                alignItems: "center",
              }}
            >
              <CenterText text={row.label} size={labelSize} color={C.muted} weight={800} />
            </div>
            <div
              style={{
                position: "absolute",
                left: L.labelWidth + pad,
                top: (rect.height - chipSize * 1.9) / 2,
                width: chipW,
                height: chipSize * 1.9,
                borderRadius: 40,
                border: `2px solid ${accent}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CenterText
                text={p >= 0.5 ? "後" : "前"}
                size={chipSize}
                color={accent}
                weight={900}
              />
            </div>
            <div style={{ ...valueStyle, opacity: 1 - p, transform: `translateY(${-p * 24}px)` }}>
              <CenterText text={row.before} size={valueSize} color={C.text} weight={800} />
            </div>
            {changed && (
              <div
                style={{ ...valueStyle, opacity: p, transform: `translateY(${(1 - p) * 24}px)` }}
              >
                <CenterText
                  text={row.after}
                  size={valueSize}
                  color={C.green}
                  weight={900}
                  glow={done ? 0.6 : 0.9}
                />
              </div>
            )}
          </div>
        );
      })}
    </Stage>
  );
}

// ---- ブラウザの枠 ----

export function BrowserScene({ visual, area, n }: SceneProps<Browser>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = browserTiming(visual, n);
  const { layout } = browserVariant(visual);
  const L = browserLayout(
    area.width,
    area.height,
    visual.tiles.length,
    layout === "grid",
    visual.title !== undefined,
  );
  const frameK = Math.min(1.05, springAt(frame, fps, t.frame, 12, 170));
  const chars = [...visual.url];
  const typed = chars
    .slice(0, Math.ceil(chars.length * prog(frame, t.url, t.url + TYPE_FRAMES)))
    .join("");
  const last = visual.tiles.length - 1;
  // 矢印は、押す少し前から動き出す
  const clickK = prog(frame, t.click - 14, t.click, easeOut);
  const loading = prog(frame, t.url, t.url + TYPE_FRAMES + 14);
  const press = hump(prog(frame, t.click, t.click + 10));
  const target = L.tiles[last]!;
  // 指し示す矢印は、窓の右上からいちばん最後の要素へ
  const from = { x: L.window.x + L.window.width - 60, y: L.window.y + 40 };
  const pointer = {
    x: lerp(from.x, target.x + target.width * 0.7, clickK),
    y: lerp(from.y, target.y + target.height * 0.6, clickK),
  };
  return (
    <Stage area={area}>
      <div
        style={{
          ...box(L.window),
          borderRadius: 22,
          border: `2px solid ${alpha(look.main, 0.6)}`,
          background: alpha(C.bg, 0.88),
          boxShadow: boxGlow(look.main, 0.5),
          opacity: Math.min(1, frameK * 1.5),
          transform: `scale(${0.9 + 0.1 * Math.min(1, frameK)})`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: L.bar.height,
            background: alpha(look.main, 0.1),
            borderBottom: `1px solid ${alpha(look.main, 0.3)}`,
          }}
        />
      </div>
      {frame >= t.frame && (
        <>
          <div
            style={{
              position: "absolute",
              left: L.window.x + 30,
              top: L.window.y + L.bar.height / 2 - 9,
              display: "flex",
              gap: 12,
              opacity: Math.min(1, frameK),
            }}
          >
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  background: alpha(look.main, 0.4),
                }}
              />
            ))}
          </div>
          <div
            style={{
              ...box(L.url),
              borderRadius: L.url.height / 2,
              border: `2px solid ${alpha(look.main, 0.5)}`,
              background: alpha(C.bg, 0.9),
              display: "flex",
              alignItems: "center",
              paddingLeft: 22,
              gap: 12,
            }}
          >
            <Icon
              name="lock"
              size={Math.round(L.url.height * 0.5)}
              color={look.sub}
              strokeWidth={2}
            />
            <div
              style={{
                fontFamily: MONO_FAMILY,
                fontSize: fitSize(visual.url, L.url.width - 90, Math.round(34 * L.scale)),
                color: C.text,
                whiteSpace: "pre",
              }}
            >
              {typed}
            </div>
          </div>
          {visual.title !== undefined && (
            <div
              style={{ ...box(L.title), ...centered, justifyContent: "flex-start", paddingLeft: 6 }}
            >
              <CenterText
                text={visual.title}
                size={fitSize(visual.title, L.title.width, Math.round(56 * L.scale))}
                color={C.text}
                weight={900}
                glow={0.4}
              />
            </div>
          )}
        </>
      )}
      {/* 読み込みの細い線: アドレスが打ち込まれたあと、窓の上から下の帯へ走る */}
      {frame >= t.url && loading > 0 && loading < 1 && (
        <div
          style={{
            position: "absolute",
            left: L.window.x,
            top: L.window.y + L.bar.height - 4,
            width: L.window.width * loading,
            height: 4,
            background: look.main,
            boxShadow: `0 0 12px ${look.main}`,
            opacity: 1 - 0.6 * loading,
          }}
        />
      )}
      {visual.title !== undefined && frame >= t.frame && (
        <div
          style={{
            position: "absolute",
            left: L.title.x + L.title.width - 64,
            top: L.title.y + L.title.height / 2 - 26,
            opacity: Math.min(1, frameK),
          }}
        >
          <Icon name="mail" size={48} color={C.muted} strokeWidth={1.8} />
          <div
            style={{
              position: "absolute",
              right: -6,
              top: -6,
              width: 22,
              height: 22,
              borderRadius: 11,
              background: C.yellow,
              boxShadow: `0 0 12px ${C.yellow}`,
              transform: `scale(${1 + 0.25 * hump(prog(frame % 60, 0, 14))})`,
            }}
          />
        </div>
      )}
      {visual.tiles.map((tile, i) => {
        const rect = L.tiles[i]!;
        const at = t.tiles[i] ?? 0;
        if (frame < at) return null;
        const k = Math.min(1.1, springAt(frame, fps, at, 10, 190));
        const isLast = i === last;
        const kind = isLast
          ? "button"
          : (["card", "toggle", "input", "card", "toggle"] as const)[i % 5]!;
        const hover = isLast ? prog(frame, t.click - 6, t.click, easeOut) : 0;
        const pressed = isLast && frame >= t.click;
        const color = pressed ? C.yellow : look.main;
        const iconSize = Math.round(Math.min(rect.height * 0.4, 72));
        const labelSize = fitSize(tile.label, rect.width - iconSize - 80, Math.round(40 * L.scale));
        const base: React.CSSProperties = {
          ...box(rect),
          borderRadius: kind === "button" ? rect.height / 2 : 18,
          opacity: Math.min(1, k * 1.6),
          transform: `scale(${(0.7 + 0.3 * Math.min(1, k)) * (pressed ? 1 - 0.04 * press : 1 + 0.03 * hover)})`,
        };
        if (kind === "toggle") {
          const on = prog(frame, at + 10, at + 20, easeOut);
          return (
            <div
              key={i}
              style={{
                ...base,
                ...centered,
                justifyContent: "space-between",
                padding: "0 28px",
                border: `2px solid ${alpha(look.main, 0.45)}`,
                background: alpha(look.main, 0.06),
              }}
            >
              <div style={{ ...centered, gap: 14 }}>
                <Icon name={tile.icon} size={iconSize * 0.8} color={look.main} strokeWidth={1.8} />
                <CenterText
                  text={tile.label}
                  size={fitSize(tile.label, rect.width - 220, Math.round(36 * L.scale))}
                  color={C.text}
                  weight={800}
                />
              </div>
              <div
                style={{
                  width: 84,
                  height: 44,
                  borderRadius: 22,
                  background: alpha(on > 0.5 ? C.green : C.muted, 0.35),
                  border: `2px solid ${on > 0.5 ? C.green : C.muted}`,
                  position: "relative",
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: 4,
                    left: 4 + 40 * on,
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    background: on > 0.5 ? C.green : C.muted,
                  }}
                />
              </div>
            </div>
          );
        }
        if (kind === "input") {
          return (
            <div
              key={i}
              style={{
                ...base,
                ...centered,
                justifyContent: "flex-start",
                gap: 16,
                padding: "0 26px",
                border: `2px solid ${alpha(look.main, 0.55)}`,
                background: alpha(C.bg, 0.9),
              }}
            >
              <Icon name={tile.icon} size={iconSize * 0.8} color={look.sub} strokeWidth={1.8} />
              <CenterText text={tile.label} size={labelSize} color={C.muted} weight={700} />
              <div
                style={{
                  width: 4,
                  height: iconSize * 0.9,
                  background: Math.floor(frame / 10) % 2 === 0 ? look.main : "transparent",
                }}
              />
            </div>
          );
        }
        if (kind === "button") {
          return (
            <div
              key={i}
              style={{
                ...base,
                ...centered,
                gap: 16,
                border: `2px solid ${alpha(color, 0.5 + 0.5 * Math.max(hover, pressed ? 1 : 0))}`,
                background: alpha(color, 0.1 + 0.2 * hover + (pressed ? 0.1 : 0)),
                boxShadow: pressed
                  ? boxGlow(C.yellow, 0.4 + press)
                  : hover > 0
                    ? boxGlow(look.main, 0.6 * hover)
                    : "none",
              }}
            >
              <Icon
                name={tile.icon}
                size={iconSize}
                color={color}
                glow={pressed}
                strokeWidth={1.8}
              />
              <CenterText text={tile.label} size={labelSize} color={C.text} weight={800} />
            </div>
          );
        }
        // カード: 絵、名前、中身を示す灰色の線
        return (
          <div
            key={i}
            style={{
              ...base,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 12,
              padding: "0 24px",
              border: `2px solid ${alpha(look.main, 0.5)}`,
              background: alpha(look.main, 0.07),
            }}
          >
            <div style={{ ...centered, justifyContent: "flex-start", gap: 14 }}>
              <div
                style={{
                  width: iconSize,
                  height: iconSize,
                  borderRadius: iconSize / 2,
                  background: alpha(look.main, 0.18),
                  ...centered,
                }}
              >
                <Icon name={tile.icon} size={iconSize * 0.62} color={look.main} strokeWidth={1.8} />
              </div>
              <CenterText text={tile.label} size={labelSize} color={C.text} weight={800} />
            </div>
            <div
              style={{
                height: 10,
                width: "86%",
                borderRadius: 5,
                background: alpha(C.muted, 0.35),
              }}
            />
            <div
              style={{
                height: 10,
                width: "58%",
                borderRadius: 5,
                background: alpha(C.muted, 0.22),
              }}
            />
          </div>
        );
      })}
      {clickK > 0 && (
        <>
          <svg
            width={22}
            height={26}
            viewBox="0 0 22 26"
            style={{
              position: "absolute",
              left: pointer.x,
              top: pointer.y,
              filter: `drop-shadow(0 0 8px ${look.main})`,
            }}
          >
            <path
              d="M2 2 L2 22 L8 16 L12 25 L16 23 L12 14 L20 14 Z"
              fill={C.text}
              stroke={C.bg}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          </svg>
          {clickK >= 1 && press > 0.02 && (
            <div
              style={{
                position: "absolute",
                left: target.x + target.width * 0.7 - 60 * press,
                top: target.y + target.height * 0.6 - 60 * press,
                width: 120 * press,
                height: 120 * press,
                borderRadius: 100,
                border: `3px solid ${alpha(C.yellow, 1 - press)}`,
              }}
            />
          )}
        </>
      )}
    </Stage>
  );
}
