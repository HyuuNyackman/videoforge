import { XMLParser } from "fast-xml-parser";

/** フィードの 1 項目を、形式 (RSS 2.0・RSS 1.0・Atom) によらず同じ形にしたもの。 */
export interface FeedItem {
  title?: string | undefined;
  link?: string | undefined;
  /** 要約 (HTML のことがある) */
  summary?: string | undefined;
  published?: string | undefined;
  /** 全文 (RSS の `content:encoded`、Atom の `content`。HTML) */
  content?: string | undefined;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  htmlEntities: true,
  parseTagValue: false,
  isArray: (name) => name === "item" || name === "entry" || name === "link",
});

type Node = unknown;

function text(node: Node): string | undefined {
  if (typeof node === "string") return node.trim() || undefined;
  if (Array.isArray(node)) return text(node[0]);
  if (node && typeof node === "object" && "#text" in node) return text(node["#text"]);
  return undefined;
}

function asObject(node: Node): Record<string, Node> | undefined {
  return node && typeof node === "object" && !Array.isArray(node)
    ? (node as Record<string, Node>)
    : undefined;
}

function linkOf(node: Node): string | undefined {
  const links = Array.isArray(node) ? node : [node];
  let fallback: string | undefined;
  for (const link of links) {
    const attrs = asObject(link);
    const href = typeof attrs?.["@_href"] === "string" ? attrs["@_href"] : undefined;
    if (href) {
      // Atom: rel がないか alternate のものが記事の URL
      const rel = attrs?.["@_rel"];
      if (rel === undefined || rel === "alternate") return href.trim();
      continue;
    }
    fallback ??= text(link);
  }
  return fallback;
}

function toItem(raw: Node): FeedItem {
  const node = asObject(raw) ?? {};
  return {
    title: text(node["title"]),
    link: linkOf(node["link"]),
    summary: text(node["description"]) ?? text(node["summary"]) ?? text(node["content"]),
    content: text(node["encoded"]) ?? text(node["content"]),
    published:
      text(node["pubDate"]) ??
      text(node["published"]) ??
      text(node["date"]) ??
      text(node["updated"]),
  };
}

/** フィードの XML を項目の並びにする。XML として読めない・項目の入れ物がないときは例外。 */
export function parseFeed(xml: string): FeedItem[] {
  const doc = asObject(parser.parse(xml));
  const root = asObject(doc?.["rss"]) ?? asObject(doc?.["RDF"]) ?? asObject(doc?.["feed"]);
  if (!root) throw new Error("RSS・Atom のフィードではありません");
  // RSS 2.0 は channel の下、RSS 1.0 (RDF) と Atom は root の直下に項目がある
  const container = asObject(root["channel"]) ?? root;
  const items = (container["item"] ?? root["item"] ?? container["entry"]) as Node;
  if (items === undefined) return [];
  return (Array.isArray(items) ? items : [items]).map(toItem);
}
