import { interpolate, useCurrentFrame } from "remotion";
import type { RenderVisual, TopicCard } from "../schema.js";
import type { Theme } from "../theme.js";
import { MONO_FAMILY, SIZES, type Layout } from "./style.js";

interface Props {
  visual: RenderVisual | undefined;
  topic: TopicCard;
  theme: Theme;
  layout: Layout;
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

function Panel({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return (
    <div
      style={{
        background: theme.panel,
        borderRadius: 28,
        padding: 48,
        borderLeft: `10px solid ${theme.accent}`,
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

function TopicCardView({ topic, theme, layout }: Omit<Props, "visual">) {
  const s = SIZES[layout];
  return (
    <Appear>
      <Panel theme={theme}>
        <div style={{ fontSize: s.small, color: theme.accent, fontWeight: 700 }}>
          {KIND_LABEL[topic.kind]}
        </div>
        <div
          style={{ fontSize: s.heading + 8, fontWeight: 800, margin: "12px 0", lineHeight: 1.25 }}
        >
          {topic.title}
        </div>
        {topic.description === undefined ? null : (
          <div style={{ fontSize: s.body - 8, color: theme.muted, lineHeight: 1.5 }}>
            {topic.description}
          </div>
        )}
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
              }}
            >
              {fact.label} {fact.value}
            </div>
          ))}
        </div>
      </Panel>
    </Appear>
  );
}

/** 画面の指定 (`RenderVisual`) の種類ごとの部品。指定がなければ題材のカード。 */
export function VisualView({ visual, topic, theme, layout }: Props) {
  const s = SIZES[layout];
  if (
    visual === undefined ||
    visual.component === "repoCard" ||
    visual.component === "articleCard"
  ) {
    return <TopicCardView topic={topic} theme={theme} layout={layout} />;
  }
  switch (visual.component) {
    case "title":
      return (
        <Appear>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: s.heading + 28, fontWeight: 800, lineHeight: 1.3 }}>
              {visual.heading}
            </div>
            {visual.sub === undefined ? null : (
              <div style={{ fontSize: s.body, color: theme.accent, marginTop: 24 }}>
                {visual.sub}
              </div>
            )}
          </div>
        </Appear>
      );
    case "bullets":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          {visual.items.map((item, i) => (
            <Appear key={item} delay={i * 8}>
              <Panel theme={theme}>
                <div style={{ fontSize: s.body, fontWeight: 600, lineHeight: 1.4 }}>{item}</div>
              </Panel>
            </Appear>
          ))}
        </div>
      );
    case "code":
      return (
        <Appear>
          <Panel theme={theme}>
            <div style={{ fontSize: s.small, color: theme.accent, marginBottom: 16 }}>
              {visual.language}
            </div>
            <pre
              style={{
                margin: 0,
                fontFamily: MONO_FAMILY,
                fontSize: layout === "landscape" ? 34 : 30,
                lineHeight: 1.45,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {visual.code}
            </pre>
          </Panel>
        </Appear>
      );
    case "compare":
      return (
        <Appear>
          <Panel theme={theme}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: s.small + 4 }}>
              <thead>
                <tr style={{ color: theme.accent, textAlign: "left" }}>
                  <th style={{ padding: 12 }} />
                  <th style={{ padding: 12 }}>{visual.left}</th>
                  <th style={{ padding: 12 }}>{visual.right}</th>
                </tr>
              </thead>
              <tbody>
                {visual.rows.map(([label, left, right]) => (
                  <tr key={label} style={{ borderTop: `2px solid ${theme.muted}55` }}>
                    <td style={{ padding: 12, color: theme.muted }}>{label}</td>
                    <td style={{ padding: 12 }}>{left}</td>
                    <td style={{ padding: 12 }}>{right}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </Appear>
      );
    case "stat":
      return (
        <Appear>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 200, fontWeight: 900, color: theme.accent, lineHeight: 1.1 }}>
              {visual.value}
            </div>
            <div style={{ fontSize: s.body, color: theme.muted, marginTop: 16 }}>
              {visual.label}
            </div>
          </div>
        </Appear>
      );
  }
}
