import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";

/** 鍵や暗号の不備。メッセージに鍵・平文は入れない。 */
export class InboxCryptoError extends Error {
  override name = "InboxCryptoError";
}

/** 認証つきの追加データ。別の用途の暗号文を取り違えないための印 */
const AAD = Buffer.from("videoforge-inbox-v1");

/** 暗号化したファイルの形 (JSON)。nonce は書くたびに作り直す。 */
export const EncryptedFile = z.strictObject({
  schemaVersion: z.literal(1),
  alg: z.literal("aes-256-gcm"),
  nonce: z.string().min(1),
  tag: z.string().min(1),
  data: z.string(),
});
export type EncryptedFile = z.infer<typeof EncryptedFile>;

/** `VF_INBOX_KEY` (base64 の 32 バイト) を読む。形が違うときは例外。 */
export function parseInboxKey(value: string): Buffer {
  const key = Buffer.from(value.trim(), "base64");
  if (key.length !== 32) {
    throw new InboxCryptoError("VF_INBOX_KEY は base64 の 32 バイトにしてください");
  }
  return key;
}

export function encryptText(key: Buffer, plaintext: string): EncryptedFile {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(AAD);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    schemaVersion: 1,
    alg: "aes-256-gcm",
    nonce: nonce.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

export function decryptText(key: Buffer, file: EncryptedFile): string {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(file.nonce, "base64"));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(file.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(file.data, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new InboxCryptoError("待ち行列を復号できません (鍵が違うか、ファイルが壊れています)");
  }
}
