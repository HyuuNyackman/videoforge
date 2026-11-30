import { describe, expect, it } from "vitest";
import { silentWav, wavDurationMs } from "./wav.js";

describe("wav", () => {
  it("作った無音の長さを読み戻せる", () => {
    expect(wavDurationMs(silentWav(1500))).toBe(1500);
    expect(wavDurationMs(silentWav(2345, 48000))).toBe(2345);
  });

  it("data の size が実際より大きくても、残りの長さで読む", () => {
    const wav = silentWav(1000);
    new DataView(wav.buffer).setUint32(40, 0xffffffff, true);
    expect(wavDurationMs(wav)).toBe(1000);
  });

  it("WAV でないとエラー", () => {
    expect(() => wavDurationMs(new Uint8Array(64))).toThrow("WAV");
  });
});
