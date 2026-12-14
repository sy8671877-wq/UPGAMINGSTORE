"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { paymentProofSchema, trackSchema, zodErrors, type FormState } from "@/lib/validation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { canAccessOrder, grantOrderAccess } from "@/server/orders/access";
import { startGatewayPayment, syncOrderGatewayPayments } from "@/server/payments/gateway";
import { customerCancelOrder, OrderError } from "@/server/orders/service";
import { submitPaymentProof } from "@/server/payments/service";
import { UploadError } from "@/server/storage/images";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

function failure(err: unknown): FormState {
  if (err instanceof OrderError || err instanceof RateLimitError || err instanceof UploadError) return { ok: false, message: err.message };
  console.error(err);
  return { ok: false, message: "Something went wrong. Please try again." };
}

export async function submitPaymentAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = paymentProofSchema.safeParse({
    orderNumber: formData.get("orderNumber"),
    transactionReference: formData.get("transactionReference"),
    payerName: formData.get("payerName") ?? "",
    payerPhone: formData.get("payerPhone") ?? "",
  });
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  const file = formData.get("screenshot");
  if (!(file instanceof File) || file.size === 0) return { ok: false, errors: { screenshot: "Upload a screenshot of your payment." } };

  const order = await db.order.findUnique({ where: { orderNumber: parsed.data.orderNumber }, select: { id: true, userId: true } });
  const user = await getCurrentUser();
  if (!order || !(await canAccessOrder(order, user))) return { ok: false, message: "Order not found." };
  try {
    await enforceRateLimit(RATE_LIMITS.paymentSubmit, order.id);
    await submitPaymentProof({
      orderId: order.id,
      screenshot: file,
      transactionReference: parsed.data.transactionReference,
      payerName: parsed.data.payerName,
      payerPhone: parsed.data.payerPhone,
    });
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/orders/${parsed.data.orderNumber}`);
  return { ok: true, message: "Payment proof received. Our team will verify it shortly." };
}

export async function cancelOrderAction(formData: FormData) {
  const orderNumber = String(formData.get("orderNumber") ?? "");
  const order = await db.order.findUnique({ where: { orderNumber }, select: { id: true, userId: true } });
  const user = await getCurrentUser();
  if (!order || !(await canAccessOrder(order, user))) return;
  // If the customer already paid online, apply that payment instead of cancelling.
  await syncOrderGatewayPayments(order.id).catch(() => null);
  try {
    await customerCancelOrder(order.id);
  } catch (err) {
    if (!(err instanceof OrderError)) throw err;
  }
  revalidatePath(`/orders/${orderNumber}`);
}

/** Order lookup for guests: order number + the email or phone used at checkout. */
export async function trackOrderAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = trackSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  try {
    await enforceRateLimit(RATE_LIMITS.orderLookup);
  } catch (err) {
    return failure(err);
  }
  const order = await db.order.findUnique({
    where: { orderNumber: parsed.data.orderNumber },
    select: { id: true, userId: true, customerEmail: true, customerPhone: true },
  });
  const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
  const contact = parsed.data.contact;
  const matches =
    !!order &&
    (order.customerEmail === contact || (digits(contact).length >= 7 && digits(order.customerPhone) === digits(contact)));
  if (!order || !matches) return { ok: false, message: "We couldn't find an order with those details. Check the order number and the email or phone used at checkout." };
  const user = await getCurrentUser();
  if (order.userId && order.userId !== user?.id) {
    return { ok: false, message: "This order belongs to a registered account. Please sign in to view it." };
  }
  await grantOrderAccess(order.id);
  redirect(`/orders/${parsed.data.orderNumber}`);
}

/** Customer: start (or resume) an online payment via APINepal and go to its secure checkout. */
export async function startOnlinePaymentAction(_: FormState, formData: FormData): Promise<FormState> {
  const orderNumber = String(formData.get("orderNumber") ?? "").toUpperCase();
  const order = await db.order.findUnique({ where: { orderNumber }, select: { id: true, userId: true } });
  const user = await getCurrentUser();
  if (!order || !(await canAccessOrder(order, user))) return { ok: false, message: "Order not found." };
  let checkoutUrl: string;
  try {
    await enforceRateLimit(RATE_LIMITS.onlinePaymentStart, order.id);
    ({ checkoutUrl } = await startGatewayPayment(order.id));
  } catch (err) {
    if (err instanceof RateLimitError || err instanceof OrderError) return { ok: false, message: err.message };
    throw err;
  }
  redirect(checkoutUrl);
}

/** Customer: ask whether an online payment has been confirmed yet (polled while waiting). */
export async function checkOnlinePaymentAction(orderNumber: string): Promise<{ status: string }> {
  const order = await db.order.findUnique({ where: { orderNumber: String(orderNumber).toUpperCase() }, select: { id: true, userId: true, status: true } });
  const user = await getCurrentUser();
  if (!order || !(await canAccessOrder(order, user))) return { status: "unknown" };
  if (order.status !== "PENDING_PAYMENT" && order.status !== "PENDING_VERIFICATION") return { status: order.status };
  try {
    await enforceRateLimit(RATE_LIMITS.onlinePaymentCheck, order.id);
  } catch {
    return { status: "rate_limited" };
  }
  const result = await syncOrderGatewayPayments(order.id).catch(() => null);
  if (result === "paid" || result === "needs_review") revalidatePath(`/orders/${orderNumber}`);
  return { status: result ?? "none" };
}
