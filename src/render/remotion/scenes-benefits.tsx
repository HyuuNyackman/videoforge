import { useCurrentFrame, useVideoConfig } from "remotion";
import type { Rect } from "../layout.js";
import { dimmedOpacity } from "../motion-rules.js";
import type { RenderVisual } from "../schema.js";
import { benefitsLayout } from "../scene-layout.js";
import { BENEFIT_FRAMES, activeBenefit, benefitsTiming } from "../scene-timing.js";
import { Icon } from "./icons.js";
import { C, alpha, boxGlow } from "./neon.js";
import { useLook } from "./palette.js";
import { CenterText, easeOut, prog } from "./scene-parts.js";
import { Stage, fitSize, formatCount, monoW, springAt, type SceneProps } from "./scenes.js";

// メリット列挙。項目が 1 つずつ順に出て、今の項目が強い (ほかは少し弱い)。
// 数のある項目は、数を大きく数え上がらせる (数字の場面と同じ書き方)。語は画面の部品に入れる (字幕の帯は出さない)。

type Benefits = Extract<RenderVisual, { component: "benefits" }>;

const box = (rect: Rect): React.CSSProperties => ({
  position: "absolute",
  left: rect.x,
  top: rect.y,
  width: rect.width,
  height: rect.height,
  boxSizing: "border-box",
});

export function BenefitsScene({ visual, area, n }: SceneProps<Benefits>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const look = useLook();
  const t = benefitsTiming(visual, n);
  const L = benefitsLayout(area.width, area.height, visual.benefits.length);
  const active = activeBenefit(t, frame);
  // 見出しと説明の大きさは、全項目で同じにそろえる (いちばん長いものが収まる大きさ)
  const headSize = Math.min(
    ...visual.benefits.map((item) => fitSize(item.head, L.body.width, Math.round(52 * L.scale))),
  );
  const textSize = Math.min(
    ...visual.benefits.map((item) => fitSize(item.text, L.body.width, Math.round(32 * L.scale))),
  );
  return (
    <Stage area={area}>
      {visual.benefits.map((item, i) => {
        const at = t.items[i] ?? 0;
        if (frame < at) return null;
        const card = L.cards[i]!;
        const k = Math.min(1, springAt(frame, fps, at, 12, 170));
        const on = i === active;
        const color = on ? look.main : look.sub;
        const stat = item.stat;
        const grow = prog(frame, at + 2, at + BENEFIT_FRAMES, easeOut);
        const statText = stat === undefined ? "" : formatCount(stat.value);
        const decimals = (statText.split(".")[1] ?? "").length;
        const shown =
          stat === undefined
            ? ""
            : (stat.value * grow).toLocaleString("en-US", {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
              });
        // 数の字は、数 (等幅) の枠に収まる大きさ。「約」と単位は、その左右に小さく付く
        const statSize =
          stat === undefined
            ? 0
            : Math.min(
                Math.round(110 * L.scale),
                Math.floor((L.stat.width * 0.56) / Math.max(1, monoW(statText))),
              );
        return (
          <div
            key={i}
            style={{
              ...box(card),
              opacity: k * (on ? 1 : dimmedOpacity(1)),
              transform: `translateX(${(1 - k) * -120}px)`,
              borderRadius: 18,
              border: `2px solid ${on ? color : alpha(color, 0.5)}`,
              background: alpha(color, on ? 0.14 : 0.06),
              boxShadow: on ? boxGlow(color, 0.8) : "none",
            }}
          >
            <div
              style={{
                ...box(L.icon),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name={item.icon}
                size={L.icon.width}
                color={color}
                glow={on}
                strokeWidth={1.8}
              />
            </div>
            <div
              style={{
                ...box(L.body),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "flex-start",
                gap: Math.round(6 * L.scale),
              }}
            >
              <CenterText
                text={item.head}
                size={headSize}
                color={C.text}
                weight={900}
                glow={on ? 0.4 : 0}
                style={{ textAlign: "left" }}
              />
              <CenterText
                text={item.text}
                size={textSize}
                color={C.muted}
                weight={700}
                style={{ textAlign: "left" }}
              />
            </div>
            {stat !== undefined && (
              <div
                style={{
                  ...box(L.stat),
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: Math.round(8 * L.scale),
                }}
              >
                {stat.approx === true && (
                  <CenterText
                    text="約"
                    size={Math.round(statSize * 0.45)}
                    color={C.muted}
                    weight={800}
                  />
                )}
                <CenterText
                  text={shown}
                  size={statSize}
                  color={grow >= 1 ? C.yellow : C.text}
                  weight={800}
                  mono
                  glow={on ? 1 : 0.3}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                />
                <CenterText
                  text={stat.unit}
                  size={fitSize(stat.unit, L.stat.width * 0.26, Math.round(44 * L.scale))}
                  color={C.text}
                  weight={800}
                />
              </div>
            )}
          </div>
        );
      })}
    </Stage>
  );
}
