import { continueRender, delayRender } from "remotion";
import monoUrl from "./fonts/JetBrainsMono-VF.ttf";
import fontUrl from "./fonts/NotoSansJP-VF.ttf";
import { FONT_NAME, MONO_NAME } from "./style.js";

/** ブラウザの FontFace のうち、使う部分だけ (tsconfig に DOM の型を入れないため) */
interface BrowserFontFace {
  load(): Promise<unknown>;
}
interface BrowserGlobals {
  FontFace: new (name: string, source: string, descriptors: { weight: string }) => BrowserFontFace;
  document: { fonts: { add(face: BrowserFontFace): void } };
}

/**
 * 同梱のフォント (本文の Noto Sans JP と、コードの JetBrains Mono) を読み込む。描画の前に読み終わるよう、
 * 終わるまでフレームを待たせる。どちらも可変フォントなので、太さ (100〜900) をそのまま指定できる。
 */
export function loadFont(): void {
  const browser = globalThis as unknown as BrowserGlobals;
  for (const [name, url] of [
    [FONT_NAME, fontUrl],
    [MONO_NAME, monoUrl],
  ] as const) {
    const handle = delayRender(`${name} を読み込みます`);
    const face = new browser.FontFace(name, `url(${url})`, { weight: "100 900" });
    face
      .load()
      .then(() => {
        browser.document.fonts.add(face);
        continueRender(handle);
      })
      .catch((error: unknown) => {
        // 読み込めないまま描くと、環境のフォントで描かれてしまう。失敗として止める
        throw error instanceof Error ? error : new Error(String(error));
      });
  }
}
