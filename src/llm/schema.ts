/** 構造化出力のスキーマに残すキー。これ以外 (`maxLength`・`pattern`・`description` など) は外す。 */
const KEPT_KEYS = new Set(["type", "properties", "required", "items", "anyOf", "const", "enum"]);

/** 値の候補がこの数より多い `enum` は外す。API が「状態が多すぎる」として断る原因になるため。 */
export const MAX_ENUM_VALUES = 8;

/**
 * Zod から作った JSON スキーマを、構造化出力に渡せる簡単な形にする。
 * 型と必須の項目だけを残し、長さ・個数・パターン・長い `enum`・説明は外す。
 * 外した制約は、受け取ったあとに Zod で検証する。
 * - `$schema` を外す。
 * - `oneOf` (判別つきの union) を `anyOf` に書き換える。Gemini のドキュメントに載っている合成のキーワードは `anyOf` だけ。
 * - `prefixItems` (タプル) は、要素が同じ形のときだけ `items` にする。
 */
export function toLlmJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const convertSchema = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(convertSchema);
    if (node === null || typeof node !== "object") return node;
    const source = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(source)) {
      if (key === "oneOf") {
        out["anyOf"] = convertSchema(child);
      } else if (key === "properties") {
        // 項目の名前は、キーワードと同じ名前でも外さない
        const properties: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(child as Record<string, unknown>)) {
          properties[name] = convertSchema(value);
        }
        out[key] = properties;
      } else if (key === "enum") {
        if (Array.isArray(child) && child.length <= MAX_ENUM_VALUES) out[key] = child;
      } else if (KEPT_KEYS.has(key)) {
        out[key] = convertSchema(child);
      }
    }
    const prefix = source["prefixItems"];
    if (Array.isArray(prefix) && prefix.length > 0 && out["items"] === undefined) {
      const items = prefix.map(convertSchema);
      const first = JSON.stringify(items[0]);
      if (items.every((item) => JSON.stringify(item) === first)) out["items"] = items[0];
    }
    return out;
  };
  return convertSchema(schema) as Record<string, unknown>;
}

/** JSON モードで、プロンプトに足す JSON の形の説明。スキーマを渡さない代わりに、文で伝える。 */
export function describeJsonShape(
  jsonSchema: Record<string, unknown>,
  notes: readonly string[] = [],
): string {
  return [
    "## 出力の形",
    "出力は、次の JSON スキーマに合う JSON の本文だけにします (前後の説明や、コードブロックの囲みは付けません)。",
    "スキーマにない項目は足さず、必須の項目は必ず入れます。",
    ...notes.map((note) => `- ${note}`),
    JSON.stringify(jsonSchema),
  ].join("\n");
}
