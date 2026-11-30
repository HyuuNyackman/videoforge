import { describe, expect, it } from "vitest";
import { appBanner } from "./version.js";

describe("appBanner", () => {
  it("名前と版を並べる", () => {
    expect(appBanner("0.0.0")).toBe("videoforge v0.0.0");
  });
});
