"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { phoneSchema, zodErrors, type FormState } from "@/lib/validation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { OrderError } from "@/server/orders/service";
import { createWalletTopup, payOrderFromWallet } from "@/server/wallet/service";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

const topupSchema = z.object({
  amount: z.string().trim().regex(/^\d{1,6}$/, "Enter a whole rupee amount, e.g. 500."),
  phone: phoneSchema,
  idempotencyKey: z.string().uuid(),
});

/** Customer: start adding money. The amount is checked on the server; payment happens on the order page. */
export async function startTopupAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in to use your wallet." };
  const parsed = topupSchema.safeParse({ amount: fd.get("amount"), phone: fd.get("phone"), idempotencyKey: fd.get("idempotencyKey") });
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  let orderNumber: string;
  try {
    await enforceRateLimit(RATE_LIMITS.walletTopup, user.id);
    const order = await createWalletTopup({ userId: user.id, amountPaisa: Number(parsed.data.amount) * 100, phone: parsed.data.phone, idempotencyKey: parsed.data.idempotencyKey });
    orderNumber = order.orderNumber;
  } catch (err) {
    if (err instanceof OrderError || err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[wallet] top-up", err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
  redirect(`/orders/${orderNumber}?placed=1`);
}

/** Customer: pay one of their unpaid orders from their wallet balance. */
export async function payFromWalletAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in to pay from your wallet." };
  const orderNumber = String(fd.get("orderNumber") ?? "");
  const order = await db.order.findUnique({ where: { orderNumber }, select: { id: true, userId: true } });
  if (!order || order.userId !== user.id) return { ok: false, message: "Order not found." };
  try {
    await enforceRateLimit(RATE_LIMITS.walletPay, user.id);
    await payOrderFromWallet({ orderId: order.id, userId: user.id });
  } catch (err) {
    if (err instanceof OrderError || err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[wallet] pay", err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
  revalidatePath(`/orders/${orderNumber}`);
  return { ok: true, message: "Paid from your wallet." };
}
