import { z } from "zod";
import { resolveMechanisms } from "../render/mechanism.js";
import { Scene, scenesByLine } from "../render/scene.js";

// 台本の JSON スキーマ。LLM にはセリフと画面の部品の選択だけを作らせ、
// 時刻・フレーム・声は作らせない (音声の実際の長さから後で決める)。
// 字数の上限は暫定値。実際の合成と描画で測ってから見直す。

/** 音声のファイル名 (`audio/<id>.wav`) に使うので、パスの区切りを含められない。 */
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "英数字・`_`・`-` だけ (40 字まで)");

/** 字幕に出す文。音声もこの文から作る。 */
export const Line = z.object({
  id: Id,
  speaker: z.string().min(1),
  text: z.string().min(1).max(120),
});
export type Line = z.infer<typeof Line>;

export const Visual = z.discriminatedUnion("component", [
  z.object({
    component: z.literal("title"),
    heading: z.string(),
    sub: z.string().optional(),
  }),
  // カードの中身は topic.json の文字から描く
  z.object({ component: z.literal("repoCard") }),
  z.object({ component: z.literal("articleCard") }),
  z.object({
    component: z.literal("bullets"),
    items: z.array(z.string().max(40)).min(2).max(5),
  }),
  z.object({
    component: z.literal("code"),
    language: z.string(),
    code: z.string().max(400),
  }),
  z.object({
    component: z.literal("compare"),
    left: z.string(),
    right: z.string(),
    rows: z.array(z.tuple([z.string(), z.string(), z.string()])).max(5),
  }),
  z.object({
    component: z.literal("stat"),
    value: z.string(),
    label: z.string(),
  }),
]);
export type Visual = z.infer<typeof Visual>;

export const SectionRole = z.enum(["hook", "overview", "detail", "usecase", "caveat", "summary"]);

export const Section = z.object({
  id: Id,
  role: SectionRole,
  heading: z.string().max(30),
  visual: Visual,
  lines: z.array(Line).min(1).max(12),
});
export type Section = z.infer<typeof Section>;

export const Speaker = z.object({
  id: z.string().min(1),
  role: z.string(),
});

/** 辞書にない、読みにくい語の読みの案。カタカナかどうかは台本の検査で見る。 */
export const Pronunciation = z.object({
  surface: z.string().min(1),
  reading: z.string().min(1),
});

/** Shorts は本編の切り抜き。続いた 1〜2 節と、Shorts 専用の始め・終わりの一言。 */
export const ShortsCut = z.object({
  sectionIds: z.array(Id).min(1).max(2),
  hook: Line,
  outro: Line,
  /**
   * 場面の型とデータ。1 つの場面は、続く 1〜4 文にまたがれる (`lineIds`)。`lineIds` は Shorts のセリフ
   * (`hook`・選んだ節のセリフ・`outro`) の id。1 文 = 1 場面の古い形 (`lineId`) も読める。
   * どの場面にも入らない文は、要点の予備の見せ方になる。古い台本には無い。
   */
  scenes: z.array(Scene).max(16).optional(),
});

export const ScriptMetadata = z.object({
  title: z.string().max(70),
  /** サムネイルに大きく出す短い文字。古い台本には無いので省けるが、新しい台本では検査で必ず求める */
  thumbnailText: z.string().min(1).max(30).optional(),
  shortsTitle: z.string().max(70),
  summary: z.string().max(400),
  tags: z.array(z.string().max(30)).max(15),
});

const ScriptShape = z.object({
  schemaVersion: z.literal(1),
  topicKey: z.string().min(1),
  speakers: z.array(Speaker).min(1),
  sections: z.array(Section).min(3).max(8),
  pronunciations: z.array(Pronunciation).max(30),
  shorts: ShortsCut,
  metadata: ScriptMetadata,
});

/**
 * 項目の間の整合 (JSON スキーマには出ない)。
 * 話し手・id の重なり・Shorts の節の選び方を見る。
 */
export const Script = ScriptShape.superRefine((script, ctx) => {
  const speakerIds = new Set<string>();
  script.speakers.forEach((speaker, i) => {
    if (speakerIds.has(speaker.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["speakers", i, "id"],
        message: `話し手の id が重なっています: ${speaker.id}`,
      });
    }
    speakerIds.add(speaker.id);
  });

  const lineIds = new Set<string>();
  const checkLine = (line: Line, path: (string | number)[]): void => {
    if (!speakerIds.has(line.speaker)) {
      ctx.addIssue({
        code: "custom",
        path: [...path, "speaker"],
        message: `speakers にない話し手です: ${line.speaker}`,
      });
    }
    if (lineIds.has(line.id)) {
      ctx.addIssue({
        code: "custom",
        path: [...path, "id"],
        message: `セリフの id が重なっています: ${line.id}`,
      });
    }
    lineIds.add(line.id);
  };

  const sectionIds = new Set<string>();
  script.sections.forEach((section, i) => {
    if (sectionIds.has(section.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "id"],
        message: `節の id が重なっています: ${section.id}`,
      });
    }
    sectionIds.add(section.id);
    section.lines.forEach((line, j) => checkLine(line, ["sections", i, "lines", j]));
  });
  checkLine(script.shorts.hook, ["shorts", "hook"]);
  checkLine(script.shorts.outro, ["shorts", "outro"]);

  // Shorts の節は、本編にあり、本編の並びで続いていること
  const indexes: number[] = [];
  script.shorts.sectionIds.forEach((id, i) => {
    const index = script.sections.findIndex((section) => section.id === id);
    if (index < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["shorts", "sectionIds", i],
        message: `本編にない節です: ${id}`,
      });
    }
    indexes.push(index);
  });
  if (
    indexes.every((index) => index >= 0) &&
    indexes.some((index, i) => i > 0 && index !== indexes[i - 1]! + 1)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["shorts", "sectionIds"],
      message: "Shorts の節は、本編で続いた節を、本編の順に選んでください",
    });
  }

  // 場面は、Shorts のセリフを語りの順に、続けて、重ならずにまたがること。
  // 仕組みの図は、続く文の場面をまとめて、決まりを満たすこと
  if (script.shorts.scenes !== undefined) {
    const order = [
      script.shorts.hook,
      ...script.sections
        .filter((section) => script.shorts.sectionIds.includes(section.id))
        .flatMap((section) => section.lines),
      script.shorts.outro,
    ].map((line) => line.id);
    const position = new Map(order.map((id, i) => [id, i]));
    const covered = new Set<string>();
    script.shorts.scenes.forEach((scene, i) => {
      const at = ["shorts", "scenes", i, "lineIds"];
      const indexes = scene.lineIds.map((id) => position.get(id));
      const unknown = scene.lineIds.find((id) => !position.has(id));
      if (unknown !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: at,
          message: `Shorts のセリフにない id です: ${unknown}`,
        });
        return;
      }
      const repeated = scene.lineIds.find((id) => covered.has(id));
      if (repeated !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: at,
          message: `別の場面にも入っているセリフです: ${repeated}`,
        });
      }
      for (const id of scene.lineIds) covered.add(id);
      if (indexes.some((index, j) => j > 0 && index !== indexes[j - 1]! + 1)) {
        ctx.addIssue({
          code: "custom",
          path: at,
          message: "場面がまたがるセリフは、語りの順に続けてください",
        });
      }
    });
    for (const run of resolveMechanisms(order, scenesByLine(script.shorts.scenes)).failed) {
      ctx.addIssue({
        code: "custom",
        path: ["shorts", "scenes"],
        message: `仕組みの図 (${run.lineIds.join("・")}) が決まりを満たしません: ${run.problem}`,
      });
    }
  }
});
export type Script = z.infer<typeof Script>;

/** Gemini の構造化出力に渡す JSON スキーマ。 */
export function scriptJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ScriptShape);
}
