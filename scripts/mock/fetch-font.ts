// パターンのフォントを、場面に出る文字だけに絞って入手する (モックのリポジトリを重くしないため)。
// Google Fonts の CSS API の `text` の指定で、絞ったフォントを受け取り、ライセンスの文と並べて置く。
//
//   pnpm tsx scripts/mock/fetch-font.ts --family "DotGothic16" --weights 400 \
//     --out scripts/mock/patterns/fonts/dotgothic16
//
// 本番に使うと決めたら、絞らない元のフォント (Google Fonts のリポジトリ) を src/render/ に入れる。
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sceneCharacters } from "./content.js";
import { fontCssUrl, licenseUrl, parseFontFaces } from "./font-source.js";

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} を取れません (${res.status})`);
  return res;
}

async function main() {
  const { values } = parseArgs({
    options: {
      family: { type: "string" },
      weights: { type: "string", default: "400" },
      out: { type: "string" },
      /** Google Fonts のリポジトリの `ofl/<dir>` の名前。既定は family を小文字にして空白を除いたもの */
      "license-dir": { type: "string" },
      /** 場面の文字に足す文字 (飾りの記号など) */
      extra: { type: "string", default: "" },
    },
  });
  if (values.family === undefined || values.out === undefined) {
    throw new Error("--family と --out を指定してください");
  }
  const weights = values.weights.split(",").map((w) => w.trim());
  const css = await (
    await fetchOk(fontCssUrl(values.family, weights, sceneCharacters(undefined, values.extra)))
  ).text();
  const faces = parseFontFaces(css);
  if (faces.length === 0) throw new Error(`CSS に @font-face がありません:\n${css}`);
  await mkdir(values.out, { recursive: true });
  const slug = values.family.replace(/\s+/g, "");
  for (const face of faces) {
    const file = join(values.out, `${slug}-${face.weight}.${face.extension}`);
    await writeFile(file, new Uint8Array(await (await fetchOk(face.url)).arrayBuffer()));
    console.log(`書きました: ${file}`);
  }
  const license = await (await fetchOk(licenseUrl(values.family, values["license-dir"]))).text();
  await writeFile(join(values.out, "OFL.txt"), license);
  console.log(`書きました: ${join(values.out, "OFL.txt")}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
