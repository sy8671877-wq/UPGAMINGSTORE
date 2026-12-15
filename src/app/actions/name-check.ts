"use server";
import { db } from "@/server/db";
import { checkPlayer } from "@/server/fulfillment/player-check";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

/**
 * ok: the in-game name. Otherwise `wrongId` says the ID is definitely wrong (ordering is blocked);
 * without it the check simply could not run (ordering is still allowed).
 */
export type NameCheckResult = { ok: true; playerName: string } | { ok: false; message: string; wrongId?: boolean };

/** Shows the customer their in-game name before paying (Botuwa nickname API). Read-only; rate-limited per IP. */
export async function checkPlayerNameAction(productSlug: string, values: Record<string, string>): Promise<NameCheckResult> {
  try {
    if (typeof productSlug !== "string" || !values || typeof values !== "object") return { ok: false, message: "Invalid request." };
    const product = await db.product.findFirst({ where: { slug: productSlug.slice(0, 120), status: "ACTIVE" }, select: { nameCheck: true } });
    await enforceRateLimit(RATE_LIMITS.nameCheck);
    const res = await checkPlayer(product?.nameCheck, values);
    switch (res.status) {
      case "verified":
        return { ok: true, playerName: res.playerName };
      case "invalid":
        return { ok: false, message: res.message, wrongId: true };
      case "off":
        return { ok: false, message: "Name check is not available for this game." };
      default:
        return { ok: false, message: "We couldn't check the name right now. Please double-check your ID." };
    }
  } catch (err) {
    if (err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[name-check]", err);
    return { ok: false, message: "We couldn't check the name right now. Please double-check your ID." };
  }
}
