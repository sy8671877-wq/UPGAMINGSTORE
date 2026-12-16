import "server-only";
import { db } from "../db";
import { audit } from "../audit";
import { emit } from "../events";
import { storage } from "../storage";
import { storeUploadedImage } from "../storage/images";
import { OrderError, transitionOrder } from "../orders/service";
import { getFulfillmentProvider } from "../fulfillment/provider";
import { getPaymentProvider } from "./provider";
import type { FieldValue } from "@/domain/input-fields";
import { isAutoDeliveryItem, startAutoDelivery } from "../fulfillment/auto-delivery";
import { creditWalletTopup } from "../wallet/service";

/**
 * Customer submits proof of a manual (QR) payment. This NEVER marks the order paid:
 * the order moves to PENDING_VERIFICATION and waits for an authorised staff member.
 */
export async function submitPaymentProof(args: {
  orderId: string;
  screenshot: File;
  transactionReference: string;
  payerName?: string | null;
  payerPhone?: string | null;
}) {
  const order = await db.order.findUniqueOrThrow({ where: { id: args.orderId } });
  if (order.status !== "PENDING_PAYMENT") {
    throw new OrderError(
      order.status === "PENDING_VERIFICATION"
        ? "Payment proof was already submitted for this order and is being verified."
        : "This order is not awaiting payment.",
    );
  }
  // Orders placed for online payment may still be paid by the manual QR as a fallback.
  let method = await db.paymentMethod.findUnique({ where: { code: order.paymentMethod } });
  // A switched-off QR is never used, even for orders placed with it: fall back to an active one.
  if (method && (getPaymentProvider(method.provider)?.kind !== "manual" || !method.isActive)) {
    method = await db.paymentMethod.findFirst({ where: { isManual: true, isActive: true }, orderBy: { sortOrder: "asc" } });
  }
  const provider = getPaymentProvider(method?.provider ?? "manual_qr");
  if (!method || !provider || provider.kind !== "manual") throw new OrderError("QR payments are not available. Please pay online instead.");

  // Store the screenshot privately before the transaction; clean it up if the transaction fails.
  const image = await storeUploadedImage(args.screenshot, { visibility: "private", folder: "payments", maxWidth: 2000, format: "jpg" });
  try {
    const payment = await db.$transaction(async (tx) => {
      const payment = await tx.paymentRecord.create({
        data: {
          orderId: order.id,
          methodCode: method.code,
          provider: provider.id,
          amountPaisa: order.totalPaisa,
          transactionReference: args.transactionReference,
          payerName: args.payerName || null,
          payerPhone: args.payerPhone || null,
          paidAt: new Date(),
          status: "SUBMITTED",
          screenshots: {
            create: {
              storageKey: image.key,
              mimeType: image.mimeType,
              sizeBytes: image.sizeBytes,
              sha256: image.sha256,
              width: image.width,
              height: image.height,
            },
          },
        },
      });
      await transitionOrder(tx, {
        orderId: order.id,
        from: "PENDING_PAYMENT",
        to: "PENDING_VERIFICATION",
        actorId: null,
        note: "Payment proof submitted by customer",
      });
      return payment;
    });
    emit({ type: "payment.submitted", orderId: order.id, orderNumber: order.orderNumber, paymentId: payment.id });
    return payment;
  } catch (err) {
    await storage.delete(image.key);
    throw err;
  }
}

/** Staff approves a submitted payment → order becomes PAID and revenue is recognised. */
export async function approvePayment(args: { paymentId: string; actorId: string; note?: string | null }) {
  const payment = await db.paymentRecord.findUniqueOrThrow({ where: { id: args.paymentId }, include: { order: true } });
  if (payment.status !== "SUBMITTED") throw new OrderError("This payment has already been reviewed.");
  if (payment.order.status !== "PENDING_VERIFICATION") throw new OrderError("The order is not awaiting verification.");

  await db.$transaction(async (tx) => {
    const res = await tx.paymentRecord.updateMany({
      where: { id: payment.id, status: "SUBMITTED" },
      data: { status: "APPROVED", verifiedById: args.actorId, verifiedAt: new Date(), adminNote: args.note || null },
    });
    if (res.count === 0) throw new OrderError("This payment has already been reviewed.");
    await transitionOrder(tx, {
      orderId: payment.orderId,
      from: "PENDING_VERIFICATION",
      to: "PAID",
      actorId: args.actorId,
      note: "Payment verified",
      extra: { paymentVerifiedAt: new Date() },
    });
    if (args.note) {
      await tx.orderNote.create({ data: { orderId: payment.orderId, authorId: args.actorId, visibility: "INTERNAL", body: `Payment approved: ${args.note}` } });
    }
    await audit(
      {
        actorId: args.actorId,
        action: "payment.approve",
        entityType: "Order",
        entityId: payment.orderId,
        summary: `Approved payment for ${payment.order.orderNumber} (ref ${payment.transactionReference ?? "-"})`,
        metadata: { paymentId: payment.id, amountPaisa: payment.amountPaisa },
      },
      tx,
    );
  });
  emit({ type: "payment.approved", orderId: payment.orderId, orderNumber: payment.order.orderNumber, paymentId: payment.id });
  emit({ type: "order.status_changed", orderId: payment.orderId, orderNumber: payment.order.orderNumber, from: "PENDING_VERIFICATION", to: "PAID" });
  await dispatchFulfillment(payment.orderId);
}

/**
 * Staff rejects a payment. With `allowResubmit` the order returns to PENDING_PAYMENT so the customer
 * can upload a correct screenshot; otherwise the order becomes REJECTED and stock/coupon are released.
 */
export async function rejectPayment(args: { paymentId: string; actorId: string; reason: string; allowResubmit: boolean; internalNote?: string | null }) {
  const payment = await db.paymentRecord.findUniqueOrThrow({ where: { id: args.paymentId }, include: { order: true } });
  if (payment.status !== "SUBMITTED") throw new OrderError("This payment has already been reviewed.");
  const to = args.allowResubmit ? "PENDING_PAYMENT" : "REJECTED";
  await db.$transaction(async (tx) => {
    const res = await tx.paymentRecord.updateMany({
      where: { id: payment.id, status: "SUBMITTED" },
      data: { status: "REJECTED", rejectionReason: args.reason, verifiedById: args.actorId, verifiedAt: new Date(), adminNote: args.internalNote || null },
    });
    if (res.count === 0) throw new OrderError("This payment has already been reviewed.");
    await transitionOrder(tx, {
      orderId: payment.orderId,
      from: "PENDING_VERIFICATION",
      to,
      actorId: args.actorId,
      note: args.allowResubmit ? `Payment not accepted: ${args.reason}. Please submit a new payment proof.` : `Payment rejected: ${args.reason}`,
    });
    if (args.internalNote) {
      await tx.orderNote.create({ data: { orderId: payment.orderId, authorId: args.actorId, visibility: "INTERNAL", body: `Payment rejected: ${args.internalNote}` } });
    }
    await audit(
      {
        actorId: args.actorId,
        action: "payment.reject",
        entityType: "Order",
        entityId: payment.orderId,
        summary: `Rejected payment for ${payment.order.orderNumber}: ${args.reason}${args.allowResubmit ? " (resubmission allowed)" : ""}`,
        metadata: { paymentId: payment.id },
      },
      tx,
    );
  });
  emit({ type: "payment.rejected", orderId: payment.orderId, orderNumber: payment.order.orderNumber, paymentId: payment.id, reason: args.reason });
  emit({ type: "order.status_changed", orderId: payment.orderId, orderNumber: payment.order.orderNumber, from: "PENDING_VERIFICATION", to });
}

/**
 * Hands paid items to their fulfilment provider. Every product is MANUAL today, so this records
 * nothing and staff deliver by hand. AUTOMATIC products would be submitted to a supplier here.
 */
export async function dispatchFulfillment(orderId: string) {
  // Wallet top-ups: credit the customer's wallet (nothing to deliver).
  const kind = (await db.order.findUnique({ where: { id: orderId }, select: { kind: true } }))?.kind;
  if (kind === "WALLET_TOPUP") {
    try {
      await creditWalletTopup(orderId);
    } catch (err) {
      console.error("[wallet] crediting top-up failed (the background check retries)", err);
    }
    return;
  }
  // Botuwa / Karauti auto top-ups (tracked per unit, see fulfillment/auto-delivery.ts).
  try {
    await startAutoDelivery(orderId);
  } catch (err) {
    console.error("[fulfillment] automatic delivery failed to start", err);
  }
  // Other registered providers (none yet besides manual).
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { product: true, package: true } } },
  });
  for (const item of order.items) {
    if (item.fulfillmentMode !== "AUTOMATIC" || isAutoDeliveryItem(item)) continue;
    const provider = getFulfillmentProvider(item.product.fulfillmentProvider);
    try {
      const result = await provider.fulfill({
        orderItemId: item.id,
        orderNumber: order.orderNumber,
        productName: item.productName,
        packageName: item.packageName,
        supplierProductCode: item.package.supplierProductCode,
        quantity: item.quantity,
        fields: item.fieldValues as FieldValue[],
      });
      await audit({ actorId: null, action: "fulfillment.dispatch", entityType: "Order", entityId: order.id, summary: `${provider.id}: ${result.status}` });
    } catch (err) {
      console.error("[fulfillment] provider failed", err);
    }
  }
}
