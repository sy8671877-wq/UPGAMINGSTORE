import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { env } from "../env";
import { audit } from "../audit";
import { emit } from "../events";
import { getSettings } from "../settings";
import { OrderError, transitionOrder } from "../orders/service";
import { dispatchFulfillment } from "./service";
import {
  APINEPAL_PROVIDER_ID,
  ApiNepalError,
  createApiNepalPayment,
  getApiNepalConfig,
  retrieveApiNepalPayment,
  verifyApiNepalSignature,
  type ApiNepalPayment,
  type BankApp,
} from "./apinepal";

/**
 * Automated online payments (APINepal: Fonepay QR, eSewa, Khalti).
 *
 * An order is marked PAID automatically only when ALL of these hold:
 *  1. APINepal's API itself reports the payment as `succeeded` (we always re-read it server-side,
 *     even after a signed webhook — a redirect or browser value is never trusted);
 *  2. the payment id is one we created for this order;
 *  3. the paid amount (integer paisa) equals what we asked for AND the order total;
 *  4. the order is still awaiting payment.
 * Anything else (amount mismatch, order already cancelled/paid, duplicate payment) is recorded and
 * flagged for staff review instead of being applied.
 */

const REUSE_PENDING_MS = 25 * 60 * 1000; // APINepal QR codes are valid for 30 minutes
const MAX_ATTEMPTS_PER_ORDER = 10;

export type GatewayAvailability = { methodCode: string; methodName: string; mode: "live" | "test"; returnsToStore: boolean } | null;

/** The online-payment method, if an admin has activated it AND the server has valid keys. */
export async function getGatewayAvailability(): Promise<GatewayAvailability> {
  const config = getApiNepalConfig();
  if (!config) return null;
  const method = await db.paymentMethod.findFirst({ where: { provider: APINEPAL_PROVIDER_ID, isActive: true }, orderBy: { sortOrder: "asc" } });
  if (!method) return null;
  return { methodCode: method.code, methodName: method.name, mode: config.mode, returnsToStore: publicAppUrl(false) !== null };
}

/**
 * APINepal rejects callback URLs that are not public (localhost, LAN addresses) with `invalid_url`.
 * Returns the store's public base URL, or null when running on a laptop/LAN. Webhooks also need https.
 */
function publicAppUrl(requireHttps: boolean): string | null {
  const url = env.appUrl.replace(/\/+$/, "");
  if (!(requireHttps ? /^https:\/\//.test(url) : /^https?:\/\//.test(url))) return null;
  if (/^https?:\/\/(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|[^/:]+\.local(?:[:/]|$))/i.test(url)) return null;
  return url;
}

function publicIpnUrl(): string | null {
  const base = publicAppUrl(true);
  return base ? `${base}/api/webhooks/apinepal` : null;
}

export type StartedPayment = { checkoutUrl: string; qrPng: string | null; bankApps: BankApp[] };

/** The QR image is large and only needed once: keep it out of the stored copy. */
function storable(raw: Record<string, unknown>) {
  const { qr_png_base64: _qr, ...rest } = raw;
  return rest as Prisma.InputJsonValue;
}

/**
 * Creates (or reuses) a gateway payment for an order awaiting payment. Returns the hosted checkout
 * URL and, with `qr`, the payable Fonepay QR image and banking-app links to show on our own page.
 */
export async function startGatewayPayment(orderId: string, opts: { qr?: boolean } = {}): Promise<StartedPayment> {
  const config = getApiNepalConfig();
  const availability = await getGatewayAvailability();
  if (!config || !availability) throw new OrderError("Online payment is not available right now. Please pay by QR instead.");

  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { gatewayPayments: { orderBy: { createdAt: "desc" } } } });
  if (order.status !== "PENDING_PAYMENT") throw new OrderError("This order is not awaiting payment.");

  const reusable = order.gatewayPayments.find(
    (g) => g.status === "PENDING" && g.amountPaisa === order.totalPaisa && g.mode === config.mode && g.checkoutUrl && Date.now() - g.createdAt.getTime() < REUSE_PENDING_MS,
  );
  if (reusable?.checkoutUrl) {
    if (!opts.qr) return { checkoutUrl: reusable.checkoutUrl, qrPng: null, bankApps: [] };
    // Reading it back serves the same QR until it expires.
    const again = await retrieveApiNepalPayment(config, reusable.providerPaymentId).catch(() => null);
    if (again?.status === "pending") return { checkoutUrl: reusable.checkoutUrl, qrPng: again.qrPng, bankApps: again.bankApps };
    if (!again) return { checkoutUrl: reusable.checkoutUrl, qrPng: null, bankApps: [] };
  }
  if (order.gatewayPayments.length >= MAX_ATTEMPTS_PER_ORDER) throw new OrderError("Too many payment attempts for this order. Please contact support.");

  const attempt = order.gatewayPayments.length + 1;
  const identifier = `${order.orderNumber}-${attempt}`;
  const settings = await getSettings();
  // On a laptop (localhost) APINepal refuses return URLs, so none are sent: the customer comes back to
  // the order page themselves and the payment is confirmed by "Check again" (a server-side status check).
  const publicBase = publicAppUrl(false);
  const orderUrl = publicBase ? `${publicBase}/orders/${order.orderNumber}` : null;

  let payment: ApiNepalPayment;
  try {
    payment = await createApiNepalPayment(config, {
      amountPaisa: order.totalPaisa,
      identifier,
      description: `Order ${order.orderNumber}`,
      customer: { first_name: order.customerName.slice(0, 60), email: order.customerEmail, mobile: order.customerPhone || undefined },
      metadata: { orderNumber: order.orderNumber, attempt: String(attempt) },
      successUrl: orderUrl ? `${orderUrl}/payment-return` : null,
      cancelUrl: orderUrl,
      ipnUrl: publicIpnUrl(),
      siteName: settings.store.storeName,
      idempotencyKey: `${order.id}-${attempt}`,
      qr: opts.qr,
    });
  } catch (err) {
    console.error("[apinepal] create payment failed", err instanceof ApiNepalError ? { status: err.status, code: err.code, message: err.message } : err);
    throw new OrderError("Could not start the online payment. Please try again in a moment or pay by QR.");
  }
  if (payment.amountPaisa !== order.totalPaisa || !payment.checkoutUrl) {
    console.error("[apinepal] unexpected create response", { id: payment.id, amount: payment.amountPaisa, expected: order.totalPaisa });
    throw new OrderError("The payment gateway returned an unexpected response. Please pay by QR or contact support.");
  }

  try {
    await db.gatewayPayment.create({
      data: {
        orderId: order.id,
        provider: APINEPAL_PROVIDER_ID,
        providerPaymentId: payment.id,
        identifier,
        amountPaisa: order.totalPaisa,
        mode: config.mode,
        checkoutUrl: payment.checkoutUrl,
        raw: storable(payment.raw),
      },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    // Same idempotency key replayed by a concurrent click: the row already exists for THIS order.
    const existing = await db.gatewayPayment.findUnique({ where: { providerPaymentId: payment.id } });
    if (existing?.orderId !== order.id) {
      console.error("[apinepal] payment id already belongs to another order", payment.id);
      throw new OrderError("The payment gateway returned an unexpected response. Please pay by QR or contact support.");
    }
  }
  return { checkoutUrl: payment.checkoutUrl, qrPng: payment.qrPng, bankApps: payment.bankApps };
}

export type SyncResult = "paid" | "pending" | "failed" | "already_processed" | "needs_review";

/**
 * Re-reads a gateway payment from APINepal and applies the result. Safe to call repeatedly and
 * concurrently (webhook + status polling): state changes use conditional updates.
 */
export async function syncGatewayPayment(gatewayPaymentId: string): Promise<SyncResult> {
  const gp = await db.gatewayPayment.findUniqueOrThrow({ where: { id: gatewayPaymentId } });
  if (gp.status === "SUCCEEDED") return gp.needsReview ? "needs_review" : "already_processed";
  const config = getApiNepalConfig();
  if (!config) throw new OrderError("Online payments are not configured on this server.");
  if (gp.mode !== config.mode) throw new OrderError(`This payment was created in ${gp.mode} mode but the server now uses ${config.mode} keys.`);

  const remote = await retrieveApiNepalPayment(config, gp.providerPaymentId);
  if (remote.id !== gp.providerPaymentId) throw new ApiNepalError("Gateway returned a different payment.", 502, "bad_response", false);

  if (remote.status === "pending") {
    await db.gatewayPayment.update({ where: { id: gp.id }, data: { lastCheckedAt: new Date() } });
    return "pending";
  }
  if (remote.status === "failed") {
    await db.gatewayPayment.updateMany({ where: { id: gp.id, status: "PENDING" }, data: { status: "FAILED", lastCheckedAt: new Date(), raw: storable(remote.raw) } });
    return "failed";
  }
  return applySucceeded(gp.id, remote);
}

async function applySucceeded(gatewayPaymentId: string, remote: ApiNepalPayment): Promise<SyncResult> {
  const gp = await db.gatewayPayment.findUniqueOrThrow({ where: { id: gatewayPaymentId }, include: { order: true } });
  const order = gp.order;
  const problems: string[] = [];
  if (remote.currency !== "NPR") problems.push(`currency ${remote.currency}`);
  if (remote.amountPaisa !== gp.amountPaisa) problems.push(`paid ${remote.amountPaisa} paisa but ${gp.amountPaisa} was requested`);
  if (gp.amountPaisa !== order.totalPaisa) problems.push(`order total is ${order.totalPaisa} paisa`);
  if (remote.identifier && remote.identifier !== gp.identifier) problems.push(`reference ${remote.identifier} does not match ${gp.identifier}`);
  if (order.status !== "PENDING_PAYMENT" && order.status !== "PENDING_VERIFICATION") problems.push(`order was already ${order.status.replace(/_/g, " ").toLowerCase()}`);

  const paidAt = remote.paidAt && !Number.isNaN(Date.parse(remote.paidAt)) ? new Date(remote.paidAt) : new Date();
  const testNote = gp.mode === "test" ? " [TEST MODE — no real money]" : "";

  if (problems.length > 0) {
    const reason = `Online payment ${gp.providerPaymentId} received but not applied automatically: ${problems.join("; ")}.`;
    const changed = await db.$transaction(async (tx) => {
      const res = await tx.gatewayPayment.updateMany({
        where: { id: gp.id, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "SUCCEEDED", needsReview: true, reviewReason: reason, paidAt, lastCheckedAt: new Date(), raw: storable(remote.raw) },
      });
      if (res.count === 0) return false;
      await tx.orderNote.create({ data: { orderId: order.id, authorId: null, visibility: "INTERNAL", body: `⚠ ${reason}${testNote} Check APINepal and refund or apply the payment manually.` } });
      await audit({ actorId: null, action: "payment.gateway_review", entityType: "Order", entityId: order.id, summary: `${order.orderNumber}: ${reason}`, metadata: { gatewayPaymentId: gp.id, mode: gp.mode } }, tx);
      return true;
    });
    return changed ? "needs_review" : "already_processed";
  }

  const result = await db.$transaction(async (tx) => {
    const res = await tx.gatewayPayment.updateMany({
      where: { id: gp.id, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "SUCCEEDED", paidAt, lastCheckedAt: new Date(), raw: storable(remote.raw) },
    });
    if (res.count === 0) return null; // another request already applied it

    const record = await tx.paymentRecord.create({
      data: {
        orderId: order.id,
        methodCode: order.paymentMethod,
        provider: APINEPAL_PROVIDER_ID,
        amountPaisa: remote.amountPaisa,
        transactionReference: gp.providerPaymentId,
        paidAt,
        status: "APPROVED",
        verifiedAt: new Date(),
        adminNote: `Confirmed automatically by APINepal${testNote}`,
        gatewayPayload: remote.raw as Prisma.InputJsonValue,
      },
    });
    await tx.gatewayPayment.update({ where: { id: gp.id }, data: { paymentRecordId: record.id } });
    // A manual screenshot that was still waiting is no longer needed.
    await tx.paymentRecord.updateMany({
      where: { orderId: order.id, status: "SUBMITTED" },
      data: { status: "REJECTED", rejectionReason: "Not needed: the order was paid online and confirmed automatically.", verifiedAt: new Date() },
    });

    let from = order.status as "PENDING_PAYMENT" | "PENDING_VERIFICATION";
    if (from === "PENDING_PAYMENT") {
      await transitionOrder(tx, { orderId: order.id, from, to: "PENDING_VERIFICATION", actorId: null, note: "Online payment received" });
      from = "PENDING_VERIFICATION";
    }
    await transitionOrder(tx, {
      orderId: order.id,
      from,
      to: "PAID",
      actorId: null,
      note: `Payment confirmed automatically (APINepal)${testNote}`,
      extra: { paymentVerifiedAt: new Date() },
    });
    await audit(
      {
        actorId: null,
        action: "payment.gateway_confirm",
        entityType: "Order",
        entityId: order.id,
        summary: `${order.orderNumber} paid online via APINepal (${gp.providerPaymentId})${testNote}`,
        metadata: { gatewayPaymentId: gp.id, amountPaisa: remote.amountPaisa, mode: gp.mode },
      },
      tx,
    );
    return record;
  });
  if (!result) return "already_processed";

  emit({ type: "payment.approved", orderId: order.id, orderNumber: order.orderNumber, paymentId: result.id });
  emit({ type: "order.status_changed", orderId: order.id, orderNumber: order.orderNumber, from: "PENDING_VERIFICATION", to: "PAID" });
  await dispatchFulfillment(order.id);
  return "paid";
}

/** Checks every unfinished gateway payment of an order (used on return from checkout and while waiting). */
export async function syncOrderGatewayPayments(orderId: string): Promise<SyncResult | null> {
  const pending = await db.gatewayPayment.findMany({
    where: { orderId, status: "PENDING", createdAt: { gt: new Date(Date.now() - 48 * 3600_000) } },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
  let best: SyncResult | null = null;
  for (const gp of pending) {
    try {
      const r = await syncGatewayPayment(gp.id);
      if (r === "paid" || r === "needs_review") return r;
      best ??= r;
    } catch (err) {
      console.error("[apinepal] status check failed", gp.providerPaymentId, err);
    }
  }
  return best;
}

/** Handles APINepal's signed server-to-server notification. */
export async function handleApiNepalWebhook(request: Request): Promise<Response> {
  const config = getApiNepalConfig();
  if (!config?.webhookSecret) return new Response("Webhook not configured", { status: 503 });
  const raw = await request.text();
  if (raw.length > 64_000) return new Response("Payload too large", { status: 413 });
  if (!verifyApiNepalSignature(raw, request.headers.get("x-anp-signature"), config.webhookSecret)) {
    return new Response("Invalid signature", { status: 400 });
  }
  let event: { event?: string; data?: { id?: unknown } };
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const id = typeof event.data?.id === "string" ? event.data.id : null;
  if (!id) return new Response("ok", { status: 200 }); // nothing we can act on
  const gp = await db.gatewayPayment.findUnique({ where: { providerPaymentId: id } });
  if (!gp) return new Response("ok", { status: 200 }); // not one of ours (or another project): acknowledge
  try {
    // Never trust the webhook body alone: re-read the payment from APINepal's API.
    await syncGatewayPayment(gp.id);
    return new Response("ok", { status: 200 });
  } catch (err) {
    console.error("[apinepal] webhook processing failed", id, err);
    // Non-2xx makes APINepal retry later.
    return new Response("Temporary error", { status: 503 });
  }
}

/** Admin: mark a flagged gateway payment as handled (after refunding or applying it by hand). */
export async function resolveGatewayReview(args: { gatewayPaymentId: string; actorId: string; note: string }) {
  const gp = await db.gatewayPayment.findUniqueOrThrow({ where: { id: args.gatewayPaymentId }, include: { order: { select: { orderNumber: true } } } });
  if (!gp.needsReview || gp.reviewedAt) throw new OrderError("This payment does not need review.");
  await db.$transaction(async (tx) => {
    await tx.gatewayPayment.update({ where: { id: gp.id }, data: { reviewedAt: new Date(), reviewedById: args.actorId } });
    await tx.orderNote.create({ data: { orderId: gp.orderId, authorId: args.actorId, visibility: "INTERNAL", body: `Online payment ${gp.providerPaymentId} reviewed: ${args.note}` } });
    await audit({ actorId: args.actorId, action: "payment.gateway_review_resolved", entityType: "Order", entityId: gp.orderId, summary: `${gp.order.orderNumber}: marked online payment ${gp.providerPaymentId} as handled — ${args.note}` }, tx);
  });
}

/**
 * Background sync: re-checks online payments started in the last 30 minutes, so an order turns Paid
 * even when the customer never comes back and no webhook can reach the server (e.g. on a laptop).
 */
export async function syncRecentGatewayPayments(limit = 10) {
  if (!getApiNepalConfig()) return 0;
  const now = Date.now();
  const rows = await db.gatewayPayment.findMany({
    where: {
      status: "PENDING",
      createdAt: { gt: new Date(now - 30 * 60_000) },
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now - 20_000) } }],
    },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true },
  });
  for (const r of rows) {
    try {
      await syncGatewayPayment(r.id);
    } catch (err) {
      console.error("[apinepal] background check failed", r.id, err instanceof Error ? err.message : err);
      await db.gatewayPayment.update({ where: { id: r.id }, data: { lastCheckedAt: new Date() } }).catch(() => {});
    }
  }
  return rows.length;
}
