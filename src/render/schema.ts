import { z } from "zod";
import { RenderSceneVisuals } from "./scene.js";

// 描画の入力 (`render-input/render-input.json`)。描画は、この JSON と
// `audio/<lineId>.wav` (BGM があれば `bgm/<file>`) だけで動く。
// `src/render/` は他のディレクトリを import しないので、台本の部品 (`Visual`) の形は
// ここで持つ。台本側の形を変えたときは、これも合わせる。

/** ファイル名 (`audio/<id>.wav`) に使うので、パスの区切りを含められない。 */
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "英数字・`_`・`-` だけ (40 字まで)");

/** 時刻と長さ (ミリ秒)。 */
const Ms = z.number().int().nonnegative();
const DurationMs = z.number().int().positive();

/** 台本の `Visual` と同じ部品。 */
export const RenderBaseVisual = z.discriminatedUnion("component", [
  z.object({ component: z.literal("title"), heading: z.string(), sub: z.string().optional() }),
  z.object({ component: z.literal("repoCard") }),
  z.object({ component: z.literal("articleCard") }),
  z.object({
    component: z.literal("bullets"),
    items: z.array(z.string().max(40)).min(2).max(5),
  }),
  z.object({ component: z.literal("code"), language: z.string(), code: z.string().max(400) }),
  z.object({
    component: z.literal("compare"),
    left: z.string(),
    right: z.string(),
    rows: z.array(z.tuple([z.string(), z.string(), z.string()])).max(5),
  }),
  z.object({ component: z.literal("stat"), value: z.string(), label: z.string() }),
]);

/** 画面の部品。台本の部品 (`RenderBaseVisual`) に、Shorts の場面の型を足したもの。 */
export const RenderVisual = z.discriminatedUnion("component", [
  ...RenderBaseVisual.options,
  ...RenderSceneVisuals,
]);
export type RenderVisual = z.infer<typeof RenderVisual>;

/** 題材のカードに出す文字。値はすべて表示用の文字列で、描画は意味を解釈しない。 */
export const TopicCard = z.object({
  kind: z.enum(["repo", "article", "product", "news"]),
  title: z.string().min(1),
  /** サムネイルに大きく出す短い文字。無ければ `title` を使う */
  thumbnail: z.string().min(1).optional(),
  description: z.string().optional(),
  /** 「星」「言語」などの見出しと値の組 */
  facts: z.array(z.object({ label: z.string(), value: z.string() })).max(6),
});

export type TopicCard = z.infer<typeof TopicCard>;

/** 字幕に出す 1 セリフ。音声は `audio/<id>.wav`。開始は動画の先頭からの時刻。 */
export const TimelineLine = z.object({
  id: Id,
  text: z.string().min(1),
  /** 画面に出すテロップ (語りの要点を縮めた 1〜2 行、改行あり)。無ければ `text` (語りの文) を字幕として出す */
  caption: z.string().min(1).optional(),
  /** `caption` の中の、光らせる語 */
  highlights: z.array(z.string().min(1)).max(2).optional(),
  startMs: Ms,
  durationMs: DurationMs,
});

export type TimelineLine = z.infer<typeof TimelineLine>;

/** 同じ画面を出す区間。Shorts の始め・終わりの一言は画面の部品を持たない。 */
export const TimelineSegment = z.object({
  id: Id,
  heading: z.string().optional(),
  visual: RenderVisual.optional(),
  startMs: Ms,
  durationMs: DurationMs,
  lines: z.array(TimelineLine).min(1),
});

export type TimelineSegment = z.infer<typeof TimelineSegment>;

export const Timeline = z
  .object({
    durationMs: DurationMs,
    segments: z.array(TimelineSegment).min(1),
  })
  .superRefine((timeline, ctx) => {
    const lineIds = new Set<string>();
    let cursor = 0;
    timeline.segments.forEach((segment, i) => {
      const at = ["segments", i] as const;
      if (segment.startMs < cursor) {
        ctx.addIssue({
          code: "custom",
          path: [...at, "startMs"],
          message: "区間は時刻の順で、重ならないようにしてください",
        });
      }
      const end = segment.startMs + segment.durationMs;
      cursor = end;
      if (end > timeline.durationMs) {
        ctx.addIssue({
          code: "custom",
          path: [...at, "durationMs"],
          message: "区間が全体の長さをはみ出しています",
        });
      }
      let lineCursor = segment.startMs;
      segment.lines.forEach((line, j) => {
        const path = [...at, "lines", j] as const;
        if (lineIds.has(line.id)) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "id"],
            message: `セリフの id が重なっています: ${line.id}`,
          });
        }
        lineIds.add(line.id);
        if (line.startMs < lineCursor) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "startMs"],
            message: "セリフは時刻の順で、重ならないようにしてください",
          });
        }
        lineCursor = line.startMs + line.durationMs;
        if (lineCursor > end) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "durationMs"],
            message: "セリフが区間をはみ出しています",
          });
        }
      });
    });
  });
export type Timeline = z.infer<typeof Timeline>;

/** BGM。`bgm/<file>` を指す。入力に書かなければ BGM は無し。 */
export const Bgm = z.object({
  file: z.string().regex(/^[A-Za-z0-9._-]+$/, "ファイル名だけ (パスの区切りは不可)"),
  /** 0〜1 */
  volume: z.number().min(0).max(1),
});

export type Bgm = z.infer<typeof Bgm>;

/** 効果音 (場面の動きに合わせて鳴らす)。入力に書かなければ効果音は無し。 */
export const Sfx = z.object({
  /** 基準の音量 (0〜1)。語りを 1 としたときの大きさ */
  volume: z.number().min(0).max(1),
  /** 語りが鳴っている間に掛ける割合 (0〜1) */
  duck: z.number().min(0).max(1),
});

export type Sfx = z.infer<typeof Sfx>;

export const RenderInput = z.object({
  schemaVersion: z.literal(1),
  /** テーマの id。描画の側が持つテーマから選ぶ */
  theme: z.string().min(1),
  topic: TopicCard,
  landscape: Timeline,
  /** その日の Shorts を作らないときは無し */
  shorts: Timeline.optional(),
  bgm: Bgm.optional(),
  sfx: Sfx.optional(),
  /** 字幕・テロップの帯を出すか。書かなければ出す */
  subtitles: z.boolean().optional(),
});
export type RenderInput = z.infer<typeof RenderInput>;

/** 入力が読む音声のセリフの id (横と Shorts の重なりは除く)。 */
export function audioLineIds(input: RenderInput): string[] {
  const ids = new Set<string>();
  for (const timeline of [input.landscape, input.shorts]) {
    for (const segment of timeline?.segments ?? []) {
      for (const line of segment.lines) ids.add(line.id);
    }
  }
  return [...ids];
}
