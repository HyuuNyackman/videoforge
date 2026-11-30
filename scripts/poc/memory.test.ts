import { describe, expect, it } from "vitest";
import { parseDockerMemUsage, startPeakSampler, sumTreeRssKb } from "./memory.js";

describe("sumTreeRssKb", () => {
  const ps = [
    "  1  0  100",
    " 10  1  1000",
    " 11 10  2000",
    " 12 10  3000",
    " 20  1  9999",
    "",
  ].join("\n");

  it("root とその子孫だけを足す", () => {
    expect(sumTreeRssKb(ps, 10)).toBe(6000);
    expect(sumTreeRssKb(ps, 11)).toBe(2000);
  });

  it("いない pid は 0", () => {
    expect(sumTreeRssKb(ps, 999)).toBe(0);
  });
});

describe("parseDockerMemUsage", () => {
  it.each([
    ["512MiB / 9.7GiB", 512],
    ["1.5GiB / 9.7GiB", 1536],
    ["1048576B / 1GiB", 1],
    ["2MB / 1GB", 2e6 / 1024 ** 2],
  ])("%s", (text, mb) => {
    expect(parseDockerMemUsage(text)).toBeCloseTo(mb, 6);
  });

  it("読めない出力はエラー", () => {
    expect(() => parseDockerMemUsage("--")).toThrow();
  });
});

describe("startPeakSampler", () => {
  it("測った中の最大を返す", async () => {
    const values = [1, 5, 3];
    let i = 0;
    const sampler = startPeakSampler(async () => values[i++ % values.length]!, 5);
    await new Promise((r) => setTimeout(r, 40));
    expect(await sampler.stop()).toBe(5);
  });
});
