// fetch-font.ts の、通信をしない部分 (URL を作る、CSS を読む)。

/** Google Fonts の CSS API (css2) の URL。`text` の文字だけを含むフォントを返させる */
export function fontCssUrl(family: string, weights: readonly string[], text: string): string {
  const spec = weights.length === 1 && weights[0] === "400" ? "" : `:wght@${weights.join(";")}`;
  const params = new URLSearchParams({ family: `${family}${spec}`, text });
  return `https://fonts.googleapis.com/css2?${params.toString()}`;
}

/** フォントのライセンスの文 (Google Fonts のリポジトリの `ofl/<dir>/OFL.txt`) の URL */
export function licenseUrl(family: string, dir?: string): string {
  const name = dir ?? family.toLowerCase().replace(/\s+/g, "");
  return `https://raw.githubusercontent.com/google/fonts/main/ofl/${name}/OFL.txt`;
}

export interface FontFaceSource {
  weight: string;
  url: string;
  extension: string;
}

/** CSS の `@font-face` から、太さとファイルの URL を取り出す */
export function parseFontFaces(css: string): FontFaceSource[] {
  const faces: FontFaceSource[] = [];
  for (const block of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    const weight = /font-weight:\s*([^;]+);/.exec(block)?.[1]?.trim() ?? "400";
    const url = /src:\s*url\(([^)]+)\)/.exec(block)?.[1]?.trim();
    if (url === undefined) continue;
    const format = /format\(['"]?([a-z0-9]+)['"]?\)/.exec(block)?.[1];
    const extension =
      format === "truetype" ? "ttf" : format === "opentype" ? "otf" : (format ?? "ttf");
    faces.push({ weight: weight.replace(/\s+/g, "-"), url, extension });
  }
  return faces;
}
