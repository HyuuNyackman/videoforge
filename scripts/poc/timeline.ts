import { RenderInput } from "../../src/render/schema.js";
import type { Script } from "../../src/core/script-schema.js";

/** セリフの間の無音と、節の終わりの間 (ミリ秒)。 */
export const LINE_GAP_MS = 300;
export const SEGMENT_TAIL_MS = 500;

/**
 * 台本と、セリフごとの音声の長さから、描画の入力 (横長の本編だけ) を作る。
 * 時刻は音声の長さから決めるので、すべての長さが要る。
 */
export function buildRenderInput(
  script: Script,
  durationsMs: ReadonlyMap<string, number>,
): RenderInput {
  let cursor = 0;
  const segments = script.sections.map((section) => {
    const startMs = cursor;
    const lines = section.lines.map((line) => {
      const durationMs = durationsMs.get(line.id);
      if (durationMs === undefined || durationMs <= 0) {
        throw new Error(`音声の長さがありません: ${line.id}`);
      }
      const out = { id: line.id, text: line.text, startMs: cursor, durationMs };
      cursor += durationMs + LINE_GAP_MS;
      return out;
    });
    cursor += SEGMENT_TAIL_MS - LINE_GAP_MS;
    return {
      id: section.id,
      heading: section.heading,
      visual: section.visual,
      startMs,
      durationMs: cursor - startMs,
      lines,
    };
  });
  return RenderInput.parse({
    schemaVersion: 1,
    theme: "dark",
    topic: {
      kind: "news",
      title: "架空の道具 Kumo",
      description: "計測用の架空の題材",
      facts: [],
    },
    landscape: { durationMs: cursor, segments },
  });
}
