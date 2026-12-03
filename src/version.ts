/** パイプラインの名前。ログや投稿のメタデータで使う。 */
export const APP_NAME = "videoforge";

export function appBanner(version: string): string {
  return `${APP_NAME} v${version}`;
}

/** `package.json` の版と同じにする (テストで確かめる) */
export const APP_VERSION = "0.0.0";

/** 外部へ出る HTTP の呼び出しで、自分を名乗る User-Agent */
export const USER_AGENT = `${APP_NAME}/${APP_VERSION} (+https://github.com/HyuuNyackman/videoforge)`;
