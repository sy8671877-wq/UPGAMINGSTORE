"use server";
import { db } from "@/server/db";
import { BotuwaError, getBotuwaConfig, lookupBotuwaPlayerName, parseNameCheck } from "@/server/fulfillment/botuwa";
import { extractPlayer } from "@/server/fulfillment/auto-delivery";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

export type NameCheckResult = { ok: true; playerName: string } | { ok: false; message: string };

/** Shows the customer their in-game name before paying (Botuwa nickname API). Read-only; rate-limited per IP. */
export async function checkPlayerNameAction(productSlug: string, values: Record<string, string>): Promise<NameCheckResult> {
  try {
    if (typeof productSlug !== "string" || !values || typeof values !== "object") return { ok: false, message: "Invalid request." };
    const product = await db.product.findFirst({ where: { slug: productSlug.slice(0, 120), status: "ACTIVE" }, select: { nameCheck: true } });
    const spec = parseNameCheck(product?.nameCheck);
    const config = getBotuwaConfig();
    if (!spec || !config) return { ok: false, message: "Name check is not available for this game." };
    const fields = Object.entries(values)
      .slice(0, 10)
      .map(([key, value]) => ({ key: String(key).slice(0, 40), label: key, value: String(value ?? "").slice(0, 40) }));
    const player = extractPlayer(fields);
    if ("error" in player) return { ok: false, message: "Enter a valid ID first (numbers only)." };
    if (spec.key === "mlbb" && !player.zoneId) return { ok: false, message: "Enter your Zone ID too." };
    await enforceRateLimit(RATE_LIMITS.nameCheck);
    const res = await lookupBotuwaPlayerName(config, spec, player.playerId, player.zoneId);
    return res.ok ? res : { ok: false, message: "No player found with this ID. Please check it." };
  } catch (err) {
    if (err instanceof RateLimitError) return { ok: false, message: err.message };
    if (err instanceof BotuwaError) return { ok: false, message: "Name check is unavailable right now. You can still order." };
    console.error("[name-check]", err);
    return { ok: false, message: "Name check is unavailable right now. You can still order." };
  }
}
