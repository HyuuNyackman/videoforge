import type { StageDefinition } from "./runner.js";
import { STAGE_NAMES } from "./types.js";

/**
 * パイプラインの段階の一覧。中身はまだ空。
 * 各段階を実装するときに、`inputs`・`outputs` (実行のディレクトリからの相対パス) と
 * `run` を埋める。
 */
export const PIPELINE_STAGES: readonly StageDefinition[] = STAGE_NAMES.map((name) => ({
  name,
  inputs: [],
  outputs: [],
  run: async (ctx) => {
    ctx.log(`${name}: まだ実装されていません`);
  },
}));
