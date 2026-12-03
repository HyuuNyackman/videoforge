// Remotion の bundler が、フォントと効果音のファイルを URL として読み込む
declare module "*.ttf" {
  const url: string;
  export default url;
}

// 効果音の WAV も同じように URL として読み込む
declare module "*.wav" {
  const url: string;
  export default url;
}
