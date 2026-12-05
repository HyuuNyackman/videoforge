import { useCurrentFrame } from "remotion";
import { OUTRO_TITLE_IN, outroTiming } from "../scene-timing.js";
import type { RenderVisual } from "../schema.js";
import { alpha } from "./neon.js";
import { useLook } from "./palette.js";
import { CenterText, easeOut, prog } from "./scene-parts.js";
import { Stage, fitSize, type SceneProps } from "./scenes.js";

type Outro = Extract<RenderVisual, { component: "outro" }>;

/**
 * 締め: 題の言葉と下線だけのシンプルな見た目。中央に文の箱は出さない。
 * 背景のアイコンの流れは、動画の背景として続く。
 */
export function OutroScene({ visual, area, n }: SceneProps<Outro>) {
  const frame = useCurrentFrame();
  const look = useLook();
  const t = outroTiming(n);
  const text = visual.title ?? "";
  const show = prog(frame, t.title, t.title + OUTRO_TITLE_IN, easeOut);
  const size = fitSize(text, area.width - 160, 104);
  const y = area.height / 2;
  if (text === "") return <Stage area={area}>{null}</Stage>;
  return (
    <Stage area={area}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: y - size,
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
      <div
        style={{
          position: "absolute",
          left: area.width / 2 - 70,
          top: y + size * 0.9,
          width: 140,
          height: 6,
          borderRadius: 3,
          background: look.main,
          boxShadow: `0 0 18px ${alpha(look.main, 0.8)}`,
          opacity: show,
          transform: `scaleX(${show})`,
        }}
      />
    </Stage>
  );
}
