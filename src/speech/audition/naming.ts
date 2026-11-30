import type { EngineId } from "../client.js";

export type DictMode = "on" | "off";

/** ファイル名に使えない文字・空白・制御文字を `_` に替える。 */
export function sanitizeName(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\\/:*?"<>|\s\u0000-\u001f]+/gu, "_");
}

export interface WavNameParts {
  engine: EngineId;
  speakerName: string;
  styleName: string;
  styleId: number;
  sentenceId: string;
  dict: DictMode;
}

/** `<engine>__<話者名>-<スタイル名>__<ID>__<文の ID>__<dict|nodict>.wav` */
export function wavFileName(parts: WavNameParts): string {
  const voice = sanitizeName(`${parts.speakerName}-${parts.styleName}`);
  const dict = parts.dict === "on" ? "dict" : "nodict";
  return `${parts.engine}__${voice}__${parts.styleId}__${sanitizeName(parts.sentenceId)}__${dict}.wav`;
}

/** 日本時間の `YYYYMMDD-HHmmss`。出力のディレクトリ名に使う。 */
export function auditionTimestamp(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const iso = jst.toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}-${iso.slice(11, 19).replaceAll(":", "")}`;
}
