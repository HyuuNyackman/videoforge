import { z } from "zod";
import type { Script } from "../core/script-schema.js";
import type { Topic } from "../core/types.js";
import { PublishError } from "./errors.js";

/** 動画の形式。設定 (`formats`) と同じ名前。 */
export type VideoFormat = "landscape" | "shorts";

/** 公開の状態は、いつも非公開。引数や設定では変えられない。 */
export const PRIVACY_STATUS = "private" as const;

/** 「科学と技術」のカテゴリ。 */
export const CATEGORY_ID = "28";

/** 概要欄に必ず入れる、AI の利用の注記。 */
export const AI_DISCLOSURE = "この動画の台本と音声は AI で生成しています。";

// YouTube の上限。タイトルは 100 字、タグは合計 500 字、概要欄は 5000 バイト
const MAX_TITLE_CHARS = 100;
const MAX_TAGS_CHARS = 500;
const MAX_DESCRIPTION_BYTES = 5000;

/**
 * `upload` の段階が読む入力 (`publish.json`)。台本の段階までに決まる文字だけを持つ。
 * 未知のキー (`privacyStatus` など) は読み捨てる。
 */
export const PublishPlan = z.object({
  schemaVersion: z.literal(1),
  topicKey: z.string().min(1),
  titles: z.object({
    landscape: z.string().min(1),
    shorts: z.string().min(1),
  }),
  /** 台本の `summary`。概要欄の本文 */
  summary: z.string(),
  tags: z.array(z.string().min(1)),
  /** 出典。題材の URL から、プログラムで入れる */
  sources: z.array(z.object({ title: z.string().optional(), url: z.url() })).min(1),
  /** `VOICEVOX:<キャラ名>` などのクレジット (空でもよい) */
  credits: z.array(z.string().min(1)),
});
export type PublishPlan = z.infer<typeof PublishPlan>;

/** 台本・題材・音声のクレジットから、`publish.json` の中身を作る。 */
export function buildPublishPlan(input: {
  script: Script;
  topic: Pick<Topic, "title" | "url">;
  credits: readonly string[];
}): PublishPlan {
  const { script, topic, credits } = input;
  return {
    schemaVersion: 1,
    topicKey: script.topicKey,
    titles: { landscape: script.metadata.title, shorts: script.metadata.shortsTitle },
    summary: script.metadata.summary,
    tags: script.metadata.tags,
    sources: [{ title: topic.title, url: topic.url }],
    credits: [...credits],
  };
}

/** `videos.insert` に送る本体。 */
export interface InsertBody {
  snippet: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
    defaultLanguage: "ja";
    defaultAudioLanguage: "ja";
  };
  status: {
    privacyStatus: typeof PRIVACY_STATUS;
    selfDeclaredMadeForKids: false;
    containsSyntheticMedia: boolean;
  };
}

export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

// タイトル・概要欄・タグに `<` `>` は使えない
const stripAngles = (text: string): string => text.replaceAll(/[<>]/g, "");

export function buildDescription(
  plan: PublishPlan,
  format: VideoFormat,
  landscapeVideoId?: string,
): string {
  const parts: string[] = [stripAngles(plan.summary.trim())];
  if (format === "shorts") {
    if (!landscapeVideoId) {
      throw new PublishError("invalid-input", "Shorts の概要欄に入れる本編の動画 ID がありません");
    }
    parts.push(`本編: ${watchUrl(landscapeVideoId)}`);
  }
  parts.push(
    [
      "出典:",
      ...plan.sources.map((s) => (s.title ? `- ${stripAngles(s.title)} ${s.url}` : `- ${s.url}`)),
    ].join("\n"),
  );
  if (plan.credits.length > 0) parts.push(plan.credits.map(stripAngles).join("\n"));
  parts.push(AI_DISCLOSURE);
  const description = parts.filter((p) => p.length > 0).join("\n\n");
  if (Buffer.byteLength(description, "utf8") > MAX_DESCRIPTION_BYTES) {
    throw new PublishError("invalid-input", "概要欄が 5000 バイトを超えています");
  }
  return description;
}

function fitTags(tags: readonly string[]): string[] {
  const result: string[] = [];
  let total = 0;
  for (const raw of tags) {
    const tag = stripAngles(raw).trim();
    if (tag === "") continue;
    // 空白を含むタグは引用符で囲まれて数えられるので、2 字足して見積もる
    const cost = tag.length + (tag.includes(" ") ? 2 : 0) + 1;
    if (total + cost > MAX_TAGS_CHARS) break;
    result.push(tag);
    total += cost;
  }
  return result;
}

/**
 * 形式ごとの `videos.insert` の本体を作る。
 * `status` はここで決めた値だけを入れる。入力に `privacyStatus` や `publishAt` があっても使わない。
 */
export function buildInsertBody(options: {
  plan: PublishPlan;
  format: VideoFormat;
  containsSyntheticMedia: boolean;
  /** Shorts のときに必要。本編の動画の ID */
  landscapeVideoId?: string | undefined;
}): InsertBody {
  const { plan, format } = options;
  const title = stripAngles(plan.titles[format]).trim();
  if (title === "" || title.length > MAX_TITLE_CHARS) {
    throw new PublishError("invalid-input", `タイトルは 1〜${MAX_TITLE_CHARS} 字にしてください`);
  }
  return {
    snippet: {
      title,
      description: buildDescription(plan, format, options.landscapeVideoId),
      tags: fitTags(plan.tags),
      categoryId: CATEGORY_ID,
      defaultLanguage: "ja",
      defaultAudioLanguage: "ja",
    },
    status: {
      privacyStatus: PRIVACY_STATUS,
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: options.containsSyntheticMedia === true,
    },
  };
}
