import "server-only";
import { db } from "../db";
import { getRequestMeta } from "./request";

export type RateLimitRule = { bucket: string; limit: number; windowSeconds: number };

export const RATE_LIMITS = {
  login: { bucket: "login", limit: 8, windowSeconds: 15 * 60 },
  register: { bucket: "register", limit: 5, windowSeconds: 60 * 60 },
  passwordReset: { bucket: "pwreset", limit: 5, windowSeconds: 60 * 60 },
  checkout: { bucket: "checkout", limit: 15, windowSeconds: 60 * 60 },
  paymentSubmit: { bucket: "paysubmit", limit: 10, windowSeconds: 60 * 60 },
  orderLookup: { bucket: "lookup", limit: 20, windowSeconds: 15 * 60 },
  coupon: { bucket: "coupon", limit: 30, windowSeconds: 15 * 60 },
  contact: { bucket: "contact", limit: 5, windowSeconds: 60 * 60 },
  onlinePaymentStart: { bucket: "gwstart", limit: 12, windowSeconds: 60 * 60 },
  onlinePaymentCheck: { bucket: "gwcheck", limit: 90, windowSeconds: 15 * 60 },
  nameCheck: { bucket: "namecheck", limit: 60, windowSeconds: 15 * 60 },
  walletTopup: { bucket: "wallettopup", limit: 10, windowSeconds: 60 * 60 },
  walletPay: { bucket: "walletpay", limit: 20, windowSeconds: 15 * 60 },
  googleSignIn: { bucket: "google", limit: 20, windowSeconds: 15 * 60 },
  quickBuy: { bucket: "quickbuy", limit: 15, windowSeconds: 60 * 60 },
  review: { bucket: "review", limit: 10, windowSeconds: 60 * 60 },
} satisfies Record<string, RateLimitRule>;

/**
 * Fixed-window counter stored in PostgreSQL, so it works across multiple app instances.
 * Returns true when the request is allowed.
 */
export async function consumeRateLimit(rule: RateLimitRule, identifier: string): Promise<boolean> {
  const now = Date.now();
  const windowMs = rule.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now / windowMs) * windowMs);
  const key = `${rule.bucket}:${identifier}:${windowStart.getTime()}`;
  const upsert = () =>
    db.rateLimit.upsert({
      where: { key },
      create: { key, count: 1, windowStart, expiresAt: new Date(windowStart.getTime() + windowMs) },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
  let row;
  try {
    row = await upsert();
  } catch {
    row = await upsert(); // concurrent insert of the same key — retry once as an update
  }
  // opportunistic cleanup (~1% of calls)
  if (Math.random() < 0.01) {
    db.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  }
  return row.count <= rule.limit;
}

export class RateLimitError extends Error {
  constructor() {
    super("Too many attempts. Please wait a few minutes and try again.");
  }
}

/** Throws RateLimitError when the caller's IP (plus optional extra key) exceeded the rule. */
export async function enforceRateLimit(rule: RateLimitRule, extra?: string) {
  const { ip } = await getRequestMeta();
  const ok = await consumeRateLimit(rule, extra ? `${ip}:${extra.toLowerCase()}` : ip);
  if (!ok) throw new RateLimitError();
}
