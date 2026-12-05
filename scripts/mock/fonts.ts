import { continueRender, delayRender } from "remotion";
import type { MockFont } from "./pattern.js";

/** ブラウザの FontFace のうち、使う部分だけ (tsconfig に DOM の型を入れないため) */
interface BrowserFontFace {
  load(): Promise<unknown>;
}
interface BrowserGlobals {
  FontFace: new (name: string, source: string, descriptors: { weight: string }) => BrowserFontFace;
  document: { fonts: { add(face: BrowserFontFace): void } };
}

/** パターンのフォントを読み込む。読み終わるまで描画を待たせ、読めなければ止める */
export function loadMockFonts(fonts: readonly MockFont[]): void {
  const browser = globalThis as unknown as BrowserGlobals;
  for (const font of fonts) {
    const handle = delayRender(`${font.family} を読み込みます`);
    const face = new browser.FontFace(font.family, `url(${font.url})`, {
      weight: font.weight ?? "400",
    });
    face
      .load()
      .then(() => {
        browser.document.fonts.add(face);
        continueRender(handle);
      })
      .catch((error: unknown) => {
        throw error instanceof Error ? error : new Error(String(error));
      });
  }
}
