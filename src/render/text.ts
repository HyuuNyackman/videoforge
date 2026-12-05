import type { RenderInput, RenderVisual, TopicCard } from "./schema.js";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** HTML の文字参照 (`&#x2F;`・`&#47;`・`&amp;`) を文字にする。二重に escape された文字も戻す。 */
export function decodeEntities(text: string): string {
  let current = text;
  for (let pass = 0; pass < 3; pass++) {
    const next = current.replace(
      /&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi,
      (match, hex, dec, name) => {
        if (name !== undefined) return NAMED_ENTITIES[String(name).toLowerCase()] ?? match;
        const code = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
        return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      },
    );
    if (next === current) break;
    current = next;
  }
  return current;
}

/**
 * 画面に出す文字から、HTML の文字参照とタグを取り除き、空白を 1 つにする。
 * 題材の本文 (HTML の断片) や、LLM の出力に混ざったマークアップを、そのまま画面に出さないため。
 */
export function plainText(text: string): string {
  return (
    decodeEntities(text)
      .replace(/<!--[\s\S]*?-->/g, " ")
      // 段落や改行のタグは空白に、文字の装飾のタグは何もない所に置き換える (日本語の語を割らない)
      .replace(/<\/?(?:p|br|div|li|ul|ol|pre|h[1-6]|tr|td|blockquote)\b[^>]*>/gi, " ")
      .replace(/<\/?[a-z][^>]*>/gi, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** 全体が JSON の文字列 (`"..."`) か、`code` を持つ JSON のオブジェクトなら、中のコードを取り出す */
function unwrapJson(text: string): string {
  const trimmed = text.trim();
  if (!/^["{]/.test(trimmed)) return text;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "string") return parsed;
    if (typeof parsed === "object" && parsed !== null && "code" in parsed) {
      const code = (parsed as { code: unknown }).code;
      if (typeof code === "string") return code;
    }
  } catch {
    // JSON ではないので、そのまま使う
  }
  return text;
}

/**
 * コードの表示用の文字にする。全体を包む ``` の囲み・`<pre><code>`・JSON の文字列を外し、
 * 文字参照を戻す。コードの中身のタグ (HTML のコードなど) は消さない。
 * 改行が `\n` の 2 文字のまま入っているときは、改行にする。
 */
export function codeText(text: string): string {
  let code = unwrapJson(decodeEntities(text));
  code = code
    .replace(/^\s*<pre[^>]*>\s*(?:<code[^>]*>)?/i, "")
    .replace(/(?:<\/code>)?\s*<\/pre>\s*$/i, "");
  const fenced = /^\s*(?:```|~~~)[^\n]*\n([\s\S]*?)\n?\s*(?:```|~~~)\s*$/.exec(code);
  if (fenced) code = fenced[1] ?? "";
  if (!code.includes("\n") && code.includes("\\n"))
    code = code.replace(/\\n/g, "\n").replace(/\\t/g, "  ");
  return code
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/^\n+|\s+$/g, "");
}

/** テロップの表示用の文字。改行は残し、行ごとに整える */
function captionText(text: string): string {
  return decodeEntities(text)
    .split(/\r?\n/u)
    .map(plainText)
    .filter((line) => line !== "")
    .join("\n");
}

function sanitizeVisual(visual: RenderVisual): RenderVisual {
  switch (visual.component) {
    case "title":
      return {
        component: "title",
        heading: plainText(visual.heading),
        ...(visual.sub === undefined ? {} : { sub: plainText(visual.sub) }),
      };
    case "bullets":
      return { component: "bullets", items: visual.items.map(plainText) };
    case "code":
      return {
        component: "code",
        language: plainText(visual.language),
        code: codeText(visual.code),
      };
    case "compare":
      return {
        component: "compare",
        left: plainText(visual.left),
        right: plainText(visual.right),
        rows: visual.rows.map(([a, b, c]) => [plainText(a), plainText(b), plainText(c)]),
      };
    case "stat":
      return { component: "stat", value: plainText(visual.value), label: plainText(visual.label) };
    case "hook": {
      const item = (i: { icon: string; label: string }) => ({
        icon: i.icon,
        label: plainText(i.label),
      });
      return { ...visual, removed: visual.removed.map(item), lit: visual.lit.map(item) };
    }
    case "network":
      return {
        ...visual,
        nodes: visual.nodes.map((node) => ({ ...node, label: plainText(node.label) })),
        flows: visual.flows.map((flow) => ({
          ...flow,
          ...(flow.label === undefined ? {} : { label: plainText(flow.label) }),
        })),
      };
    case "counter":
      return { ...visual, unit: plainText(visual.unit), chips: visual.chips.map(plainText) };
    case "outro":
      return { ...visual, question: plainText(visual.question) };
    case "versus":
      return {
        ...visual,
        left: { ...visual.left, label: plainText(visual.left.label) },
        right: { ...visual.right, label: plainText(visual.right.label) },
        rows: visual.rows.map((row) => ({
          ...row,
          label: plainText(row.label),
          left: plainText(row.left),
          right: plainText(row.right),
        })),
      };
    case "procedure":
      return {
        ...visual,
        stages: visual.stages.map((stage) => ({ ...stage, label: plainText(stage.label) })),
      };
    case "chart":
      return {
        ...visual,
        unit: plainText(visual.unit),
        bars: visual.bars.map((bar) => ({ ...bar, label: plainText(bar.label) })),
      };
    case "snippet":
      return {
        ...visual,
        lines: visual.lines.map(codeText),
        ...(visual.lang === undefined ? {} : { lang: plainText(visual.lang) }),
      };
    case "stack":
      return {
        ...visual,
        layers: visual.layers.map((layer) => ({ ...layer, label: plainText(layer.label) })),
      };
    case "timeline":
      return {
        ...visual,
        points: visual.points.map((point) => ({
          when: plainText(point.when),
          label: plainText(point.label),
        })),
      };
    case "beforeafter":
      return {
        ...visual,
        rows: visual.rows.map((row) => ({
          label: plainText(row.label),
          before: plainText(row.before),
          after: plainText(row.after),
        })),
        ...(visual.title === undefined ? {} : { title: plainText(visual.title) }),
      };
    case "benefits":
      return {
        ...visual,
        benefits: visual.benefits.map((item) => ({
          ...item,
          head: plainText(item.head),
          text: plainText(item.text),
          ...(item.stat === undefined
            ? {}
            : { stat: { ...item.stat, unit: plainText(item.stat.unit) } }),
        })),
      };
    case "browser":
      return {
        ...visual,
        url: plainText(visual.url),
        ...(visual.title === undefined ? {} : { title: plainText(visual.title) }),
        tiles: visual.tiles.map((tile) => ({ ...tile, label: plainText(tile.label) })),
      };
    case "warning":
      return {
        ...visual,
        alerts: visual.alerts.map((alert) => ({ ...alert, label: plainText(alert.label) })),
        ...(visual.title === undefined ? {} : { title: plainText(visual.title) }),
      };
    default:
      return visual;
  }
}

function sanitizeTopic(topic: TopicCard): TopicCard {
  const description = topic.description === undefined ? "" : plainText(topic.description);
  return {
    kind: topic.kind,
    title: plainText(topic.title),
    ...(topic.thumbnail === undefined ? {} : { thumbnail: plainText(topic.thumbnail) }),
    ...(description === "" ? {} : { description }),
    facts: topic.facts.map((f) => ({ label: plainText(f.label), value: plainText(f.value) })),
  };
}

/** 描画の入力の、画面に出す文字をすべて表示用にする (コードは `codeText`)。元の入力は変えない。 */
export function sanitizeRenderInput(input: RenderInput): RenderInput {
  const timeline = (t: RenderInput["landscape"]): RenderInput["landscape"] => ({
    ...t,
    segments: t.segments.map((segment) => ({
      ...segment,
      ...(segment.heading === undefined ? {} : { heading: plainText(segment.heading) }),
      ...(segment.visual === undefined ? {} : { visual: sanitizeVisual(segment.visual) }),
      lines: segment.lines.map((line) => ({
        ...line,
        text: plainText(line.text),
        ...(line.caption === undefined ? {} : { caption: captionText(line.caption) }),
        ...(line.highlights === undefined ? {} : { highlights: line.highlights.map(plainText) }),
      })),
    })),
  });
  return {
    ...input,
    topic: sanitizeTopic(input.topic),
    landscape: timeline(input.landscape),
    ...(input.shorts === undefined ? {} : { shorts: timeline(input.shorts) }),
  };
}
