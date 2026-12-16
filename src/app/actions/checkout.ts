"use server";
import { z } from "zod";
import { cartLineSchema, checkoutSchema, emailSchema, zodErrors } from "@/lib/validation";
import { publicQuote, quoteCart, type PublicQuote } from "@/server/orders/quote";
import { createOrder, OrderError } from "@/server/orders/service";
import { assertPlayersExist } from "@/server/fulfillment/player-check";
import { payOrderFromWallet } from "@/server/wallet/service";
import { WALLET_METHOD_CODE } from "@/domain/wallet";
import { grantOrderAccess } from "@/server/orders/access";
import { getCurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/settings";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

const quoteInput = z.object({
  items: z.array(cartLineSchema).max(20),
  couponCode: z.string().trim().max(40).optional(),
  email: z.string().optional(),
});

export async function quoteCartAction(input: unknown): Promise<PublicQuote | { error: string }> {
  const parsed = quoteInput.safeParse(input);
  if (!parsed.success) return { error: "Your cart could not be read. Please refresh." };
  if (parsed.data.items.length === 0) return publicQuote({ lines: [], subtotalPaisa: 0, discountPaisa: 0, totalPaisa: 0, coupon: null, valid: false });
  try {
    if (parsed.data.couponCode) await enforceRateLimit(RATE_LIMITS.coupon);
  } catch (e) {
    if (e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
  const email = emailSchema.safeParse(parsed.data.email);
  const user = await getCurrentUser();
  const quote = await quoteCart(parsed.data.items, { couponCode: parsed.data.couponCode, customerEmail: email.success ? email.data : null, reseller: !!user?.isReseller });
  return publicQuote(quote);
}

export type PlaceOrderResult =
  | { ok: true; orderNumber: string }
  | { ok: false; message: string; errors?: Record<string, string>; quote?: PublicQuote };

export async function placeOrderAction(input: unknown): Promise<PlaceOrderResult> {
  const user = await getCurrentUser();
  // Signed-in customers type no contact details: the account's own are used (phone is optional).
  const parsed = (user ? checkoutSchema.extend({ customerPhone: z.string().max(20) }) : checkoutSchema).safeParse(
    user && input && typeof input === "object" ? { ...input, customerName: user.name, customerEmail: user.email, customerPhone: user.phone ?? "" } : input,
  );
  if (!parsed.success) return { ok: false, message: "Please fix the highlighted fields.", errors: zodErrors(parsed.error) };
  const settings = await getSettings();
  if (!user && !settings.checkout.guestCheckout) return { ok: false, message: "Please sign in to place an order." };
  try {
    await enforceRateLimit(RATE_LIMITS.checkout);
    // Never take money for a player ID the game says does not exist.
    const players = await assertPlayersExist(parsed.data.items);
    if (!players.ok) return { ok: false, message: players.message };
    const { order } = await createOrder({
      idempotencyKey: parsed.data.idempotencyKey,
      userId: user?.id ?? null,
      customerName: parsed.data.customerName,
      customerEmail: parsed.data.customerEmail,
      customerPhone: parsed.data.customerPhone,
      paymentMethod: parsed.data.paymentMethod,
      couponCode: parsed.data.couponCode || null,
      customerNote: parsed.data.customerNote || null,
      items: parsed.data.items,
    });
    if (!order.userId) await grantOrderAccess(order.id);
    if (parsed.data.paymentMethod === WALLET_METHOD_CODE && user && order.userId === user.id && order.status === "PENDING_PAYMENT") {
      // Pay straight away. If it fails (e.g. balance changed meanwhile), the order page offers other ways to pay.
      await payOrderFromWallet({ orderId: order.id, userId: user.id }).catch((err) => {
        if (!(err instanceof OrderError)) console.error("[checkout] wallet payment", err);
      });
    }
    return { ok: true, orderNumber: order.orderNumber };
  } catch (err) {
    if (err instanceof OrderError) return { ok: false, message: err.message, quote: err.details?.quote ? publicQuote(err.details.quote) : undefined };
    if (err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[checkout]", err);
    return { ok: false, message: "We couldn't place your order. Please try again." };
  }
}
