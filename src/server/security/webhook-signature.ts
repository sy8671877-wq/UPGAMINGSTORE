import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a `t=<unix>,v1=<hex>` webhook signature where v1 = HMAC-SHA256(secret, `${t}.${rawBody}`).
 * Used by APINepal (X-ANP-Signature), Botuwa (X-Megaknight-Signature) and Karauti (X-Karauti-Signature). Rejects anything older or
 * newer than 5 minutes, and accepts any of several v1 values (sent during a secret rotation).
 */
export function verifyTimestampedSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = new Map<string, string[]>();
  for (const piece of header.split(",")) {
    const i = piece.indexOf("=");
    if (i <= 0) continue;
    const k = piece.slice(0, i).trim();
    parts.set(k, [...(parts.get(k) ?? []), piece.slice(i + 1).trim()]);
  }
  const t = parts.get("t")?.[0];
  const sigs = parts.get("v1") ?? [];
  if (!t || !/^\d{1,12}$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowSeconds - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.`).update(rawBody, "utf8").digest("hex"));
  return sigs.some((sig) => {
    const given = Buffer.from(sig);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
