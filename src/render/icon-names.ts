/**
 * 場面の図で使えるアイコンの名前。LLM にはこの名前だけで指定させ、一覧にない名前は予備のアイコンに替える。
 * 形は `remotion/icons.tsx` にある (Lucide の形を写したもの)。
 */
export const ICON_NAMES = [
  "server",
  "monitor",
  "laptop",
  "smartphone",
  "cpu",
  "gpu",
  "database",
  "cloud",
  "globe",
  "network",
  "brain",
  "user",
  "users",
  "lock",
  "key",
  "shield",
  "code",
  "terminal",
  "file",
  "folder",
  "git-branch",
  "git-merge",
  "package",
  "zap",
  "clock",
  "chart",
  "search",
  "message",
  "mail",
  "building",
  "x",
  "check",
  "bot",
  "wifi",
  "layers",
  "download",
  "alert",
  "box",
  "rocket",
  "flag",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** 一覧にない名前のときに使うアイコン */
export const FALLBACK_ICON: IconName = "box";

const KNOWN: ReadonlySet<string> = new Set(ICON_NAMES);

/** 名前を一覧の名前にする。一覧にない名前は予備のアイコン */
export function resolveIconName(name: string): IconName {
  const lowered = name.trim().toLowerCase();
  return KNOWN.has(lowered) ? (lowered as IconName) : FALLBACK_ICON;
}
