// 効果音の WAV を作り直す。使い方: pnpm exec tsx scripts/sfx/generate.ts
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { encodeWav, SFX_NAMES, synthesize } from "./synth.js";

const OUT = fileURLToPath(new URL("../../src/render/remotion/sfx/", import.meta.url));

await mkdir(OUT, { recursive: true });
for (const name of SFX_NAMES) {
  const wav = encodeWav(synthesize(name));
  await writeFile(`${OUT}${name}.wav`, wav);
  console.log(`${name}.wav ${wav.byteLength} バイト`);
}
