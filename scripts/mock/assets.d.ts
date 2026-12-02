// Remotion の bundler が、フォントと画像のファイルを URL として読み込む (`.ttf` は src/render/ で宣言済み)
declare module "*.otf" {
  const url: string;
  export default url;
}
declare module "*.woff2" {
  const url: string;
  export default url;
}
declare module "*.png" {
  const url: string;
  export default url;
}
