// Remotion の bundler が、フォントのファイルを URL として読み込む
declare module "*.ttf" {
  const url: string;
  export default url;
}
