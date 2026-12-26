/**
 * The eval hook receives a TMS API key per conversation; we need it again for later
 * messages. It is stored AES-256-GCM encrypted with APP_SECRET and never logged.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key() {
  const secret = process.env.APP_SECRET || "dev-only-secret-change-me";
  return createHash("sha256").update(secret).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/** Stable, non-reversible tenant id for an API key (so data from different keys never mixes). */
export function tenantOf(apiKey: string): string {
  return "t_" + createHash("sha256").update(apiKey).digest("hex").slice(0, 12);
}
