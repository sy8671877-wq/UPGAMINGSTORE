"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { cartLineSchema } from "@/lib/validation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { canAccessOrder } from "@/server/orders/access";
import { createOrder, OrderError } from "@/server/orders/service";
import { startGatewayPayment, syncOrderGatewayPayments } from "@/server/payments/gateway";
import type { BankApp } from "@/server/payments/apinepal";
import { payOrderFromWallet } from "@/server/wallet/service";
import { assertPlayersExist } from "@/server/fulfillment/player-check";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

const input = z.object({
  idempotencyKey: z.string().uuid(),
  paymentMethod: z.string().min(1).max(40),
  item: cartLineSchema,
  couponCode: z.string().trim().max(40).optional(),
});

export type QuickBuyResult =
  | { ok: false; message: string; needLogin?: boolean; wrongId?: boolean }
  /** paid: go and watch delivery; order: finish paying on the order page (manual QR, or a fallback) */
  | { ok: true; orderNumber: string; next: "paid" | "order"; message?: string }
  | { ok: true; orderNumber: string; next: "qr"; qrPng: string | null; bankApps: BankApp[]; checkoutUrl: string };

/**
 * "Pay now" from the product page for a signed-in customer: the order is placed with the contact
 * details of their account (nothing to type), priced on the server, then paid straight away from the
 * wallet, or a payable QR is returned to show in the popup.
 */
export async function quickBuyAction(raw: unknown): Promise<QuickBuyResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Please check your details and try again." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in to buy.", needLogin: true };

  let order;
  try {
    await enforceRateLimit(RATE_LIMITS.quickBuy);
    if (parsed.data.couponCode) await enforceRateLimit(RATE_LIMITS.coupon);
    // Never take money for a player ID the game says does not exist.
    const players = await assertPlayersExist([parsed.data.item]);
    if (!players.ok) return { ok: false, message: players.message, wrongId: true };
    ({ order } = await createOrder({
      idempotencyKey: parsed.data.idempotencyKey,
      userId: user.id,
      customerName: user.name,
      customerEmail: user.email,
      customerPhone: user.phone ?? "",
      paymentMethod: parsed.data.paymentMethod,
      couponCode: parsed.data.couponCode ? parsed.data.couponCode.toUpperCase() : null, // checked and priced on the server
      customerNote: null,
      items: [parsed.data.item],
    }));
  } catch (err) {
    if (err instanceof OrderError || err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[quick-buy]", err);
    return { ok: false, message: "We couldn't place your order. Please try again." };
  }
  if (order.userId !== user.id) return { ok: false, message: "Duplicate request. Please refresh and try again." };
  if (order.status !== "PENDING_PAYMENT") return { ok: true, orderNumber: order.orderNumber, next: order.status === "PENDING_VERIFICATION" ? "order" : "paid" };

  const method = await db.paymentMethod.findUnique({ where: { code: order.paymentMethod }, select: { provider: true, isManual: true } });
  if (method?.provider === "wallet") {
    try {
      await payOrderFromWallet({ orderId: order.id, userId: user.id });
      return { ok: true, orderNumber: order.orderNumber, next: "paid" };
    } catch (err) {
      if (!(err instanceof OrderError)) console.error("[quick-buy] wallet", err);
      return { ok: true, orderNumber: order.orderNumber, next: "order", message: err instanceof OrderError ? err.message : undefined };
    }
  }
  if (method && !method.isManual) {
    try {
      await enforceRateLimit(RATE_LIMITS.onlinePaymentStart, order.id);
      const started = await startGatewayPayment(order.id, { qr: true });
      return { ok: true, orderNumber: order.orderNumber, next: "qr", ...started };
    } catch (err) {
      if (!(err instanceof OrderError || err instanceof RateLimitError)) console.error("[quick-buy] gateway", err);
      return { ok: true, orderNumber: order.orderNumber, next: "order", message: err instanceof Error ? err.message : undefined };
    }
  }
  return { ok: true, orderNumber: order.orderNumber, next: "order" };
}

/**
 * Polled by the QR popup. Reads the order from the database (kept current by the payment webhook and
 * the background sync); every few calls `recheck` also asks the gateway directly.
 */
export async function quickBuyStatusAction(orderNumber: string, recheck: boolean): Promise<{ status: string }> {
  const order = await db.order.findUnique({ where: { orderNumber: String(orderNumber).toUpperCase().slice(0, 40) }, select: { id: true, userId: true, status: true } });
  const user = await getCurrentUser();
  if (!order || !(await canAccessOrder(order, user))) return { status: "unknown" };
  if (order.status !== "PENDING_PAYMENT" || !recheck) return { status: order.status };
  try {
    await enforceRateLimit(RATE_LIMITS.onlinePaymentCheck, order.id);
  } catch {
    return { status: order.status };
  }
  const result = await syncOrderGatewayPayments(order.id).catch(() => null);
  if (result === "paid" || result === "needs_review") revalidatePath(`/orders/${orderNumber}`);
  const now = await db.order.findUnique({ where: { id: order.id }, select: { status: true } });
  return { status: now?.status ?? order.status };
}
