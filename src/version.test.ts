import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { APP_VERSION, appBanner, USER_AGENT } from "./version.js";

describe("appBanner", () => {
  it("名前と版を並べる", () => {
    expect(appBanner("0.0.0")).toBe("videoforge v0.0.0");
  });
});

describe("USER_AGENT", () => {
  it("package.json の版と連絡先を含む", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
    expect(USER_AGENT).toBe(
      `videoforge/${pkg.version} (+https://github.com/HyuuNyackman/videoforge)`,
    );
  });
});
