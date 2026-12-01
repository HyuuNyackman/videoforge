import { continueRender, delayRender } from "remotion";
import fontUrl from "./fonts/NotoSansJP-VF.ttf";
import { FONT_NAME } from "./style.js";

/** ブラウザの FontFace のうち、使う部分だけ (tsconfig に DOM の型を入れないため) */
interface BrowserFontFace {
  load(): Promise<unknown>;
}
interface BrowserGlobals {
  FontFace: new (name: string, source: string, descriptors: { weight: string }) => BrowserFontFace;
  document: { fonts: { add(face: BrowserFontFace): void } };
}

/**
 * 同梱のフォントを読み込む。描画の前に読み終わるよう、終わるまでフレームを待たせる。
 * 可変フォントなので、字幕・題・サムネイルの太さ (700〜900) をそのまま指定できる。
 */
export function loadFont(): void {
  const browser = globalThis as unknown as BrowserGlobals;
  const handle = delayRender(`${FONT_NAME} を読み込みます`);
  const face = new browser.FontFace(FONT_NAME, `url(${fontUrl})`, { weight: "100 900" });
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
