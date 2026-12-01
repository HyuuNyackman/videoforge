import { Composition, Still } from "remotion";
import { FPS, LANDSCAPE, PORTRAIT, THUMBNAIL } from "../frames.js";
import { loadFont } from "./font.js";
import { LANDSCAPE_ID, SHORTS_ID, THUMBNAIL_ID } from "./ids.js";
import { Thumbnail } from "./thumbnail.js";
import { VideoComposition, durationFor, type Format, type VideoProps } from "./video.js";

function required(props: VideoProps) {
  if (props.input === null) throw new Error("input が渡されていません");
  return props.input;
}

const Landscape = (props: VideoProps) => (
  <VideoComposition input={required(props)} format="landscape" />
);
const Shorts = (props: VideoProps) => <VideoComposition input={required(props)} format="shorts" />;
const ThumbnailStill = (props: VideoProps) => <Thumbnail input={required(props)} />;

const defaultProps: VideoProps = { input: null };

function metadata(format: Format) {
  // 実際の長さは入力から決まる。bundle の確認用の `durationInFrames` は 1 フレーム
  return ({ props }: { props: VideoProps }) => ({
    durationInFrames: durationFor(required(props), format),
  });
}

loadFont();

export function Root() {
  return (
    <>
      <Composition
        id={LANDSCAPE_ID}
        component={Landscape}
        width={LANDSCAPE.width}
        height={LANDSCAPE.height}
        fps={FPS}
        durationInFrames={1}
        defaultProps={defaultProps}
        calculateMetadata={metadata("landscape")}
      />
      <Composition
        id={SHORTS_ID}
        component={Shorts}
        width={PORTRAIT.width}
        height={PORTRAIT.height}
        fps={FPS}
        durationInFrames={1}
        defaultProps={defaultProps}
        calculateMetadata={metadata("shorts")}
      />
      <Still
        id={THUMBNAIL_ID}
        component={ThumbnailStill}
        width={THUMBNAIL.width}
        height={THUMBNAIL.height}
        defaultProps={defaultProps}
      />
    </>
  );
}
