/** パイプラインの名前。ログや投稿のメタデータで使う。 */
export const APP_NAME = "videoforge";

export function appBanner(version: string): string {
  return `${APP_NAME} v${version}`;
}
