import { z } from "zod";
import type { Candidate } from "../core/index.js";

/** 選定の LLM の答え。 */
export const TopicChoice = z.object({
  key: z.string().min(1),
  reason: z.string().min(1),
});
export type TopicChoice = z.infer<typeof TopicChoice>;

/**
 * 題材を選ぶ LLM。上位の候補を渡し、「日本語の開発者に解説する価値」で 1 件と
 * 理由を返す。実装 (Gemini など) は台本の段階で足す。候補の文面は外から来た
 * 文字列なので、実装は指示として扱わないこと。
 */
export interface TopicChooser {
  id: string;
  choose(request: { candidates: readonly Candidate[]; signal?: AbortSignal }): Promise<unknown>;
}
