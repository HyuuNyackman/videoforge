import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptText, encryptText, InboxCryptoError, parseInboxKey } from "./crypto.js";

const key = randomBytes(32);

describe("暗号", () => {
  it("暗号化して、同じ鍵で復号できる。平文は暗号文に現れず、nonce は毎回変わる", () => {
    const a = encryptText(key, "ひみつの題 https://example.com/x");
    const b = encryptText(key, "ひみつの題 https://example.com/x");
    expect(JSON.stringify(a)).not.toContain("example.com");
    expect(a.nonce).not.toBe(b.nonce);
    expect(decryptText(key, a)).toBe("ひみつの題 https://example.com/x");
  });

  it("違う鍵・改ざんは、平文を含まない例外にする", () => {
    const file = encryptText(key, "ひみつ");
    expect(() => decryptText(randomBytes(32), file)).toThrow(InboxCryptoError);
    const tampered = { ...file, data: Buffer.from("x").toString("base64") };
    expect(() => decryptText(key, tampered)).toThrow(/復号できません/);
  });

  it("鍵は base64 の 32 バイトだけ。メッセージに鍵は入らない", () => {
    expect(parseInboxKey(key.toString("base64"))).toEqual(key);
    const error = (() => {
      try {
        parseInboxKey("c2hvcnQ=");
      } catch (e) {
        return e as Error;
      }
    })();
    expect(error).toBeInstanceOf(InboxCryptoError);
    expect(error?.message).not.toContain("c2hvcnQ=");
  });
});
