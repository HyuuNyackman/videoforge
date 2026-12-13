// render.ts の --pattern の扱い (ブラウザを使わない部分)。
import { relative, sep } from "node:path";

/** パターンの id は `<2 桁の番号>-<小文字の英字と数字、ハイフン>` */
const PATTERN_ID = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPatternId(id: string): boolean {
  return PATTERN_ID.test(id);
}

/** `patterns/` のファイル名の一覧から、パターンの id を番号の順に返す */
export function listPatternIds(fileNames: readonly string[]): string[] {
  return fileNames
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => f.slice(0, -".tsx".length))
    .filter(isPatternId)
    .sort();
}

/** import の文字列にする相対パス (`./` から始まり、区切りは `/`、拡張子は `.js`) */
function importPath(fromDir: string, file: string): string {
  const rel = relative(fromDir, file).split(sep).join("/");
  const withJs = rel.replace(/\.tsx?$/, ".js");
  return withJs.startsWith(".") ? withJs : `./${withJs}`;
}

/** パターン 1 つを登録する入口のファイルの中身 */
export function entrySource({
  entryDir,
  rootFile,
  patternFile,
}: {
  entryDir: string;
  rootFile: string;
  patternFile: string;
}): string {
  return [
    `import { registerRoot } from "remotion";`,
    `import { patternRoot } from ${JSON.stringify(importPath(entryDir, rootFile))};`,
    `import { pattern } from ${JSON.stringify(importPath(entryDir, patternFile))};`,
    "",
    "registerRoot(patternRoot(pattern));",
    "",
  ].join("\n");
}
