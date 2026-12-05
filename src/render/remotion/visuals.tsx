import { interpolate, useCurrentFrame } from "remotion";
import { clampRows, fitCode, pickSize, wrapToWidth } from "../fit.js";
import type { Rect } from "../layout.js";
import type { RenderVisual, TopicCard } from "../schema.js";
import { textWidth } from "../subtitle.js";
import type { Theme } from "../theme.js";
import { MechanismView } from "./mechanism.js";
import { OutroScene } from "./outro.js";
import { BenefitsScene } from "./scenes-benefits.js";
import {
  BeforeAfterScene,
  BrowserScene,
  ChartScene,
  SnippetScene,
  StackScene,
  TimelineScene,
} from "./scenes-more.js";
import { CounterScene, HookScene, NetworkScene } from "./scenes.js";
import { ProcedureScene, VersusScene, WarningScene } from "./scenes-kinds.js";
import { MONO_FAMILY, SIZES, type Layout } from "./style.js";

interface Props {
  visual: RenderVisual | undefined;
  topic: TopicCard;
  theme: Theme;
  layout: Layout;
  /** 部品を置ける領域。部品は、この中に収まるよう字の大きさを決める */
  area: Rect;
  /** その区間の語りの長さ (フレーム)。場面の動きの時刻の元 */
  frames: number;
}

/** 字の大きさの候補 (大きい順)。`from` から `to` まで `step` ずつ */
function sizesFrom(from: number, to: number, step = 2): number[] {
  const out: number[] = [];
  for (let size = from; size >= to; size -= step) out.push(size);
  return out;
}

/** 文字を行に分けて出す。折り返しは計算した行で行い、ブラウザには任せない */
function Rows({ rows }: { rows: readonly string[] }) {
  return (
    <>
      {rows.map((row, i) => (
        <div key={i} style={{ whiteSpace: "pre" }}>
          {row}
        </div>
      ))}
    </>
  );
}

/** 出てくるときの動き (下からふわっと)。 */
function Appear({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  const frame = useCurrentFrame() - delay;
  const t = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return <div style={{ opacity: t, transform: `translateY(${(1 - t) * 24}px)` }}>{children}</div>;
}

/** `Panel` の左の線の太さ */
const PANEL_BORDER = 10;

function Panel({
  theme,
  children,
  padding = 48,
}: {
  theme: Theme;
  children: React.ReactNode;
  padding?: number;
}) {
  return (
    <div
      style={{
        background: theme.panel,
        borderRadius: 28,
        padding,
        borderLeft: `${PANEL_BORDER}px solid ${theme.accent}`,
        boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
      }}
    >
      {children}
    </div>
  );
}

const KIND_LABEL: Record<TopicCard["kind"], string> = {
  repo: "リポジトリ",
  article: "記事",
  product: "プロダクト",
  news: "ニュース",
};

/** 題材のカード。題と説明を、領域の高さに収まるよう字を小さくし、収まらない説明は行を省く */
function TopicCardView({ topic, theme, layout, area }: Omit<Props, "visual" | "frames">) {
  const s = SIZES[layout];
  const padding = 48;
  const inner = area.width - padding * 2 - PANEL_BORDER;
  const factsHeight = topic.facts.length === 0 ? 0 : s.small * 1.5 + 32;
  const labelHeight = s.small * 1.4 + 24;
  const available = area.height - padding * 2 - labelHeight - factsHeight;
  const descRowsMax = [4, 3, 2, 1, 0];
  const fit = (titleSize: number) => {
    const titleRows = wrapToWidth(topic.title, inner, titleSize);
    const descSize = Math.round(titleSize * 0.65);
    const descRows =
      topic.description === undefined ? [] : wrapToWidth(topic.description, inner, descSize);
    const titleHeight = titleRows.length * titleSize * 1.25;
    for (const max of descRowsMax) {
      const shown = Math.min(max, descRows.length);
      const height = titleHeight + (shown === 0 ? 0 : 16 + shown * descSize * 1.5);
      if (height <= available) {
        return {
          ok: true,
          titleRows,
          descSize,
          descRows: clampRows(descRows, shown, inner / descSize),
        };
      }
    }
    return { ok: false, titleRows, descSize, descRows: [] as string[] };
  };
  const titleSize = pickSize(sizesFrom(s.heading + 8, 32, 4), (size) => fit(size).ok);
  const { titleRows, descSize, descRows } = fit(titleSize);
  return (
    <Appear>
      <Panel theme={theme}>
        <div style={{ fontSize: s.small, color: theme.accent, fontWeight: 700, marginBottom: 24 }}>
          {KIND_LABEL[topic.kind]}
        </div>
        <div style={{ fontSize: titleSize, fontWeight: 800, lineHeight: 1.25 }}>
          <Rows rows={titleRows} />
        </div>
        {descRows.length === 0 ? null : (
          <div style={{ fontSize: descSize, color: theme.muted, lineHeight: 1.5, marginTop: 16 }}>
            <Rows rows={descRows} />
          </div>
        )}
        {topic.facts.length === 0 ? null : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginTop: 32 }}>
            {topic.facts.map((fact) => (
              <div
                key={fact.label}
                style={{
                  background: theme.accent,
                  color: theme.onAccent,
                  borderRadius: 999,
                  padding: "10px 28px",
                  fontSize: s.small,
                  fontWeight: 700,
                  lineHeight: 1.5,
                }}
              >
                {fact.label} {fact.value}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </Appear>
  );
}

/** 箇条書き。項目の数と折り返しから、全部が領域に収まる字の大きさを決める */
function BulletsView({
  items,
  theme,
  layout,
  area,
}: {
  items: readonly string[];
  theme: Theme;
  layout: Layout;
  area: Rect;
}) {
  const s = SIZES[layout];
  const gap = 20;
  const plan = (size: number) => {
    const padding = Math.round(size * 0.55);
    const inner = area.width - padding * 2 - PANEL_BORDER;
    const rows = items.map((item) => wrapToWidth(item, inner, size));
    const height = rows.reduce((sum, r) => sum + r.length * size * 1.4 + padding * 2, 0);
    return { padding, rows, total: height + gap * (items.length - 1) };
  };
  const size = pickSize(sizesFrom(s.body, 24), (candidate) => plan(candidate).total <= area.height);
  const { padding, rows } = plan(size);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap }}>
      {rows.map((itemRows, i) => (
        <Appear key={i} delay={i * 8}>
          <Panel theme={theme} padding={padding}>
            <div style={{ fontSize: size, fontWeight: 600, lineHeight: 1.4 }}>
              <Rows rows={itemRows} />
            </div>
          </Panel>
        </Appear>
      ))}
    </div>
  );
}

/** コード。等幅のフォントで、領域に収まる字の大きさにし、横にあふれる行は文字で折る */
function CodeView({
  language,
  code,
  theme,
  layout,
  area,
}: {
  language: string;
  code: string;
  theme: Theme;
  layout: Layout;
  area: Rect;
}) {
  const s = SIZES[layout];
  const padding = 40;
  const labelHeight = language === "" ? 0 : s.small * 1.4 + 16;
  const { fontSize, rows } = fitCode(code, {
    widthPx: area.width - padding * 2 - PANEL_BORDER,
    heightPx: area.height - padding * 2 - labelHeight,
    fontSizes: sizesFrom(layout === "landscape" ? 34 : 30, 16),
    lineHeight: 1.45,
  });
  return (
    <Appear>
      <Panel theme={theme} padding={padding}>
        {language === "" ? null : (
          <div style={{ fontSize: s.small, color: theme.accent, marginBottom: 16 }}>{language}</div>
        )}
        <pre
          style={{
            margin: 0,
            fontFamily: MONO_FAMILY,
            fontSize,
            lineHeight: 1.45,
            // 等幅のフォントの合字 (`=>` など) は使わず、書かれた文字のまま出す
            fontVariantLigatures: "none",
          }}
        >
          <Rows rows={rows} />
        </pre>
      </Panel>
    </Appear>
  );
}

/** 比較の表。セルの折り返しから、全部が領域に収まる字の大きさを決める */
function CompareView({
  visual,
  theme,
  area,
}: {
  visual: Extract<RenderVisual, { component: "compare" }>;
  theme: Theme;
  area: Rect;
}) {
  const padding = 40;
  const cell = 12;
  const inner = area.width - padding * 2 - PANEL_BORDER;
  const widths = [inner * 0.22, inner * 0.39, inner * 0.39];
  const plan = (size: number) => {
    const rowsOf = (cells: readonly string[]) =>
      cells.map((text, i) => wrapToWidth(text, (widths[i] ?? inner) - cell * 2, size));
    const table = [
      rowsOf(["", visual.left, visual.right]),
      ...visual.rows.map((row) => rowsOf(row)),
    ];
    const height = table.reduce(
      (sum, row) => sum + Math.max(1, ...row.map((r) => r.length)) * size * 1.35 + cell * 2,
      0,
    );
    return { table, height };
  };
  const size = pickSize(sizesFrom(38, 20), (c) => plan(c).height <= area.height - padding * 2);
  const [head, ...body] = plan(size).table;
  const renderRow = (row: string[][], key: string, style: React.CSSProperties) => (
    <tr key={key} style={style}>
      {row.map((rows, i) => (
        <td
          key={i}
          style={{
            padding: cell,
            width: widths[i] ?? inner,
            color: i === 0 && key !== "head" ? theme.muted : undefined,
          }}
        >
          <Rows rows={rows} />
        </td>
      ))}
    </tr>
  );
  return (
    <Appear>
      <Panel theme={theme} padding={padding}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            fontSize: size,
            lineHeight: 1.35,
          }}
        >
          <tbody>
            {head === undefined
              ? null
              : renderRow(head, "head", { color: theme.accent, fontWeight: 700 })}
            {body.map((row, i) =>
              renderRow(row, `row-${i}`, { borderTop: `2px solid ${theme.muted}55` }),
            )}
          </tbody>
        </table>
      </Panel>
    </Appear>
  );
}

/** 画面の指定 (`RenderVisual`) の種類ごとの部品。指定がなければ題材のカード。 */
export function VisualView({ visual, topic, theme, layout, area, frames }: Props) {
  const s = SIZES[layout];
  if (
    visual === undefined ||
    visual.component === "repoCard" ||
    visual.component === "articleCard"
  ) {
    return <TopicCardView topic={topic} theme={theme} layout={layout} area={area} />;
  }
  switch (visual.component) {
    case "hook":
      return <HookScene visual={visual} area={area} n={frames} />;
    case "network":
      return <NetworkScene visual={visual} area={area} n={frames} />;
    case "mechanism":
      return <MechanismView visual={visual} area={area} n={frames} />;
    case "counter":
      return <CounterScene visual={visual} area={area} n={frames} />;
    case "outro":
      return <OutroScene visual={visual} area={area} n={frames} />;
    case "versus":
      return <VersusScene visual={visual} area={area} n={frames} />;
    case "procedure":
      return <ProcedureScene visual={visual} area={area} n={frames} />;
    case "warning":
      return <WarningScene visual={visual} area={area} n={frames} />;
    case "chart":
      return <ChartScene visual={visual} area={area} n={frames} />;
    case "snippet":
      return <SnippetScene visual={visual} area={area} n={frames} />;
    case "stack":
      return <StackScene visual={visual} area={area} n={frames} />;
    case "timeline":
      return <TimelineScene visual={visual} area={area} n={frames} />;
    case "beforeafter":
      return <BeforeAfterScene visual={visual} area={area} n={frames} />;
    case "benefits":
      return <BenefitsScene visual={visual} area={area} n={frames} />;
    case "browser":
      return <BrowserScene visual={visual} area={area} n={frames} />;
    case "title": {
      const subRows = visual.sub === undefined ? [] : wrapToWidth(visual.sub, area.width, s.body);
      const subHeight = subRows.length === 0 ? 0 : 24 + subRows.length * s.body * 1.4;
      const size = pickSize(sizesFrom(s.heading + 28, 36, 4), (candidate) => {
        const rows = wrapToWidth(visual.heading, area.width, candidate);
        return rows.length * candidate * 1.3 + subHeight <= area.height;
      });
      return (
        <Appear>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.3 }}>
              <Rows rows={wrapToWidth(visual.heading, area.width, size)} />
            </div>
            {subRows.length === 0 ? null : (
              <div
                style={{ fontSize: s.body, color: theme.accent, marginTop: 24, lineHeight: 1.4 }}
              >
                <Rows rows={subRows} />
              </div>
            )}
          </div>
        </Appear>
      );
    }
    case "bullets":
      return <BulletsView items={visual.items} theme={theme} layout={layout} area={area} />;
    case "code":
      return (
        <CodeView
          language={visual.language}
          code={visual.code}
          theme={theme}
          layout={layout}
          area={area}
        />
      );
    case "compare":
      return <CompareView visual={visual} theme={theme} area={area} />;
    case "stat": {
      const labelRows = wrapToWidth(visual.label, area.width, s.body);
      const labelHeight = 16 + labelRows.length * s.body * 1.4;
      const valueSize = Math.max(
        48,
        Math.min(
          200,
          Math.floor(area.width / Math.max(1, textWidth(visual.value))),
          Math.floor((area.height - labelHeight) / 1.1),
        ),
      );
      return (
        <Appear>
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                fontSize: valueSize,
                fontWeight: 900,
                color: theme.accent,
                lineHeight: 1.1,
                whiteSpace: "nowrap",
              }}
            >
              {visual.value}
            </div>
            <div style={{ fontSize: s.body, color: theme.muted, marginTop: 16, lineHeight: 1.4 }}>
              <Rows rows={labelRows} />
            </div>
          </div>
        </Appear>
      );
    }
  }
}
