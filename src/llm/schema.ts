/**
 * Zod から作った JSON スキーマを、構造化出力に渡せる形にする。
 * - `$schema` を外す。
 * - `oneOf` (判別つきの union) を `anyOf` に書き換える。Gemini と Groq の
 *   ドキュメントに載っている合成のキーワードは `anyOf` だけ。
 */
export function toLlmJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const convert = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(convert);
    if (value === null || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === "$schema") continue;
      out[key === "oneOf" ? "anyOf" : key] = convert(child);
    }
    return out;
  };
  return convert(schema) as Record<string, unknown>;
}
