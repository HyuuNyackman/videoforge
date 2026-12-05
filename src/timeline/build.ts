import type { Script } from "../core/script-schema.js";
import { CAPTION_CHARS_DEFAULT, fallbackCaption } from "../render/caption.js";
import { resolveMechanisms } from "../render/mechanism.js";
import { withCues } from "../render/narration-cues.js";
import { pointsFromText, sceneToVisual } from "../render/scene.js";
import type { RenderVisual, Timeline } from "../render/schema.js";

/** タイムラインの 1 区間の元。`visual` を持たない区間は、Shorts の始め・終わりの一言。 */
export interface Part {
  id: string;
  heading?: string;
  visual?: RenderVisual;
  lines: PartLine[];
}

export interface PartLine {
  id: string;
  text: string;
  /** 画面に出すテロップと、その中の光らせる語 (Shorts の場面があるとき) */
  caption?: string;
  highlights?: string[];
}

export interface Gaps {
  lineMs: number;
  sectionMs: number;
}

/** セリフの音声の長さ (ミリ秒)。台本の `Line.id` で引く。 */
export type Durations = ReadonlyMap<string, number>;

function durationOf(durations: Durations, id: string): number {
  const ms = durations.get(id);
  if (ms === undefined) throw new Error(`セリフの音声の長さがありません: ${id}`);
  // 描画の入力は 0 より長い長さを要る
  return Math.max(1, Math.round(ms));
}

/** 区間の並びの、全体の長さ。 */
export function totalMs(parts: readonly Part[], durations: Durations, gaps: Gaps): number {
  let total = 0;
  parts.forEach((part, i) => {
    if (i > 0) total += gaps.sectionMs;
    part.lines.forEach((line, j) => {
      if (j > 0) total += gaps.lineMs;
      total += durationOf(durations, line.id);
    });
  });
  return total;
}

/**
 * 音声の長さからタイムラインを作る。セリフの間に `lineMs`、区間の間に `sectionMs` を足す。
 * 最初のセリフは 0 秒から始まる。
 */
export function buildTimeline(parts: readonly Part[], durations: Durations, gaps: Gaps): Timeline {
  let cursor = 0;
  const segments = parts.map((part, i) => {
    if (i > 0) cursor += gaps.sectionMs;
    const startMs = cursor;
    const lines = part.lines.map((line, j) => {
      if (j > 0) cursor += gaps.lineMs;
      const lineStart = cursor;
      const durationMs = durationOf(durations, line.id);
      cursor += durationMs;
      return {
        id: line.id,
        text: line.text,
        ...(line.caption === undefined ? {} : { caption: line.caption }),
        ...(line.highlights === undefined || line.highlights.length === 0
          ? {}
          : { highlights: line.highlights }),
        startMs: lineStart,
        durationMs,
      };
    });
    return {
      id: part.id,
      ...(part.heading === undefined ? {} : { heading: part.heading }),
      ...(part.visual === undefined ? {} : { visual: part.visual }),
      startMs,
      durationMs: cursor - startMs,
      lines,
    };
  });
  return { durationMs: cursor, segments };
}

/** 本編の区間 (節の順)。 */
export function landscapeParts(script: Script): Part[] {
  return script.sections.map((section) => ({
    id: section.id,
    heading: section.heading,
    visual: section.visual,
    lines: section.lines.map(({ id, text }) => ({ id, text })),
  }));
}

export interface ShortsOptions {
  /** 予備のテロップの字数の上限。省くと既定 */
  captionChars?: number;
}

export interface ShortsResult {
  /** 作れなかったときは無し (`reason` に理由) */
  timeline?: Timeline;
  /** 上限に収めるために外したセリフの id (後ろから) */
  droppedLineIds: string[];
  reason?: string;
}

/**
 * Shorts のタイムライン: 始めの一言 + 本編の選んだ節 + 終わりの一言。
 * 本編のセリフの音声をそのまま使うので、`durations` に本編と `hook`・`outro` の長さを渡す。
 * 合計が `maxMs` を超えたら、選んだ節の後ろのセリフから外す (セリフがなくなった節は出さない)。
 * 外すと選んだ節にセリフが 1 つも残らなくなるときは、Shorts を作らない。
 */
export function buildShorts(
  script: Script,
  durations: Durations,
  gaps: Gaps,
  maxMs: number,
  options: ShortsOptions = {},
): ShortsResult {
  const { hook, outro, sectionIds } = script.shorts;
  const sections = landscapeParts(script).filter((part) => sectionIds.includes(part.id));
  const scenes = new Map((script.shorts.scenes ?? []).map((scene) => [scene.lineId, scene]));
  // 場面があるときは、語りの文ごとに 1 つの区間にして、その文の場面とテロップを出す
  const sceneMode = scenes.size > 0;
  const captionChars = options.captionChars ?? CAPTION_CHARS_DEFAULT;

  // 仕組みの図は、続く文の場面をまとめて決める (文を外したときは、その文の手順も外す)
  let mechanisms = resolveMechanisms([], scenes);
  const scenePart = (
    line: { id: string; text: string },
    fallbackVisual: (text: string) => RenderVisual | undefined,
  ): Part => {
    const scene = scenes.get(line.id);
    const caption = scene?.caption ?? fallbackCaption(line.text, captionChars);
    const highlights = scene?.caption === undefined ? [] : (scene.highlights ?? []);
    const visual =
      scene === undefined
        ? fallbackVisual(line.text)
        : scene.component === "mechanism"
          ? (mechanisms.visuals.get(line.id) ?? fallbackVisual(line.text))
          : withCues(sceneToVisual(scene), line.text);
    return {
      id: line.id,
      ...(visual === undefined ? {} : { visual }),
      lines: [{ id: line.id, text: line.text, caption, highlights }],
    };
  };
  const bulletsFor = (text: string): RenderVisual => ({
    component: "bullets",
    items: pointsFromText(text),
  });

  const assemble = (): Part[] => {
    if (sceneMode) {
      const order = [hook, ...sections.flatMap((section) => section.lines), outro].map((l) => l.id);
      mechanisms = resolveMechanisms(order, scenes, { dropMissing: true });
    }
    return sceneMode
      ? [
          scenePart(hook, () => undefined),
          ...sections.flatMap((section) =>
            section.lines.map((line) => scenePart(line, bulletsFor)),
          ),
          scenePart(outro, () => undefined),
        ]
      : [
          { id: "shorts-hook", lines: [{ id: hook.id, text: hook.text }] },
          ...sections.filter((section) => section.lines.length > 0),
          { id: "shorts-outro", lines: [{ id: outro.id, text: outro.text }] },
        ];
  };
  // 場面のときは、区間の間も文の間と同じ間にする
  const partGaps = sceneMode ? { lineMs: gaps.lineMs, sectionMs: gaps.lineMs } : gaps;

  const droppedLineIds: string[] = [];
  while (totalMs(assemble(), durations, partGaps) > maxMs) {
    const bodyLines = sections.reduce((n, section) => n + section.lines.length, 0);
    const last = sections.findLast((section) => section.lines.length > 0);
    if (last === undefined || bodyLines <= 1) {
      return {
        droppedLineIds,
        reason: `Shorts が ${maxMs} ms に収まらず、節のセリフを外しきれません`,
      };
    }
    droppedLineIds.push(last.lines.pop()!.id);
  }
  return { timeline: buildTimeline(assemble(), durations, partGaps), droppedLineIds };
}
