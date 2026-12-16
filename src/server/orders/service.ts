import "server-only";
import { db, type Tx } from "../db";
import { audit } from "../audit";
import { getApiNepalConfig, APINEPAL_PROVIDER_ID } from "../payments/apinepal";
import { emit } from "../events";
import { quoteCart, type CartLineInput, type Quote } from "./quote";
import { generateOrderNumber } from "@/domain/order-number";
import {
  canTransition,
  PAID_STATUSES,
  STOCK_RELEASE_STATUSES,
  STATUS_LABELS,
  type OrderStatusValue,
} from "@/domain/order-status";
import { Prisma } from "@/generated/prisma/client";

export class OrderError extends Error {
  constructor(
    message: string,
    public details?: { quote?: Quote },
  ) {
    super(message);
  }
}

type CreateOrderInput = {
  idempotencyKey: string;
  userId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  paymentMethod: string;
  couponCode?: string | null;
  customerNote?: string | null;
  items: CartLineInput[];
  /** Reseller API: the reseller's own order reference and the key that placed it. */
  apiReference?: string | null;
  apiKeyId?: string | null;
};

/**
 * Creates an order atomically:
 *  - re-prices everything from the database (never from the browser)
 *  - reserves stock with conditional decrements (no overselling under concurrency)
 *  - consumes a coupon use with a conditional increment
 *  - is idempotent on `idempotencyKey` (double-clicks / retries return the same order)
 */
export async function createOrder(input: CreateOrderInput) {
  const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.customerEmail !== input.customerEmail) throw new OrderError("Duplicate request. Please refresh and try again.");
    return { order: existing, duplicate: true };
  }

  const method = await db.paymentMethod.findUnique({ where: { code: input.paymentMethod } });
  if (!method || !method.isActive) throw new OrderError("Please choose an available payment method.");
  if (method.provider === "wallet" && !input.userId) throw new OrderError("Sign in to pay from your wallet.");
  if (!method.isManual && method.provider !== "wallet" && !(await isGatewayMethodUsable(method.provider))) throw new OrderError("Online payment is not available right now. Please choose another payment method.");

  try {
    const order = await db.$transaction(
      async (tx) => {
        // Serialise concurrent submissions that share an idempotency key, so a
        // double-submit returns the first order instead of competing for stock.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
        const dup = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
        if (dup) return { ...dup, __duplicate: true as const };

        // Reseller prices only for an account staff approved as a reseller (read here, never from the request).
        const buyer = input.userId ? await tx.user.findUnique({ where: { id: input.userId }, select: { isReseller: true, isActive: true } }) : null;
        const reseller = !!buyer?.isActive && !!buyer.isReseller;
        const quote = await quoteCart(input.items, { couponCode: input.couponCode, customerEmail: input.customerEmail, tx, reseller });
        if (!quote.valid) throw new OrderError("Some items in your cart need attention.", { quote });
        if (input.couponCode && !quote.coupon) throw new OrderError(quote.couponError ?? "Coupon is not valid.", { quote });
        if (quote.totalPaisa <= 0) throw new OrderError("Order total must be greater than zero.");

        const orderNumber = await uniqueOrderNumber(tx);

        // Reserve stock for tracked packages.
        const reserved: { packageId: string; qty: number; stockAfter: number | null }[] = [];
        const perPackage = new Map<string, number>();
        for (const l of quote.lines) perPackage.set(l.packageId, (perPackage.get(l.packageId) ?? 0) + l.quantity);
        for (const [packageId, qty] of perPackage) {
          const pkg = await tx.productPackage.findUniqueOrThrow({ where: { id: packageId }, select: { stock: true, name: true } });
          if (pkg.stock === null) continue;
          const res = await tx.productPackage.updateMany({
            where: { id: packageId, stock: { gte: qty } },
            data: { stock: { decrement: qty } },
          });
          if (res.count === 0) throw new OrderError(`Sorry, "${pkg.name}" just went out of stock.`);
          const after = await tx.productPackage.findUniqueOrThrow({ where: { id: packageId }, select: { stock: true } });
          reserved.push({ packageId, qty, stockAfter: after.stock });
        }

        if (quote.coupon) {
          const c = await tx.coupon.findUniqueOrThrow({ where: { id: quote.coupon.id } });
          const res = await tx.coupon.updateMany({
            where: { id: c.id, ...(c.usageLimit !== null ? { usedCount: { lt: c.usageLimit } } : {}) },
            data: { usedCount: { increment: 1 } },
          });
          if (res.count === 0) throw new OrderError("This coupon has reached its usage limit.");
        }

        const created = await tx.order.create({
          data: {
            orderNumber,
            idempotencyKey: input.idempotencyKey,
            userId: input.userId,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerPhone: input.customerPhone,
            status: "PENDING_PAYMENT",
            subtotalPaisa: quote.subtotalPaisa,
            discountPaisa: quote.discountPaisa,
            totalPaisa: quote.totalPaisa,
            couponId: quote.coupon?.id ?? null,
            couponCode: quote.coupon?.code ?? null,
            paymentMethod: method.code,
            customerNote: input.customerNote || null,
            resellerPricing: quote.lines.some((l) => l.isResellerPrice),
            apiReference: input.apiReference ?? null,
            apiKeyId: input.apiKeyId ?? null,
            items: {
              create: quote.lines.map((l) => ({
                productId: l.productId,
                packageId: l.packageId,
                productName: l.productName,
                packageName: l.packageName,
                unitPricePaisa: l.unitPricePaisa,
                unitCostPaisa: l.unitCostPaisa,
                quantity: l.quantity,
                lineTotalPaisa: l.lineTotalPaisa,
                fieldValues: l.fieldValues,
                fulfillmentMode: l.fulfillmentMode,
              })),
            },
            statusHistory: { create: { toStatus: "PENDING_PAYMENT", note: "Order placed", customerVisible: true } },
          },
        });

        for (const r of reserved) {
          await tx.inventoryMovement.create({
            data: { packageId: r.packageId, change: -r.qty, stockAfter: r.stockAfter, reason: "ORDER_RESERVED", orderId: created.id },
          });
        }
        return { ...created, __duplicate: false as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 },
    );
    const { __duplicate, ...plain } = order;
    if (__duplicate) {
      if (plain.customerEmail !== input.customerEmail) throw new OrderError("Duplicate request. Please refresh and try again.");
      return { order: plain, duplicate: true };
    }
    emit({ type: "order.created", orderId: plain.id, orderNumber: plain.orderNumber });
    return { order: plain, duplicate: false };
  } catch (err) {
    // Unique violation on idempotencyKey = a concurrent duplicate submission won the race.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return { order: again, duplicate: true };
    }
    throw err;
  }
}

export async function uniqueOrderNumber(tx: Tx): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const n = generateOrderNumber();
    if (!(await tx.order.findUnique({ where: { orderNumber: n }, select: { id: true } }))) return n;
  }
  throw new Error("Could not allocate an order number");
}

/** Returns reserved stock and the coupon use when an order ends without delivery. */
export async function releaseOrderReservations(tx: Tx, orderId: string, actorId: string | null) {
  const moves = await tx.inventoryMovement.findMany({ where: { orderId } });
  const net = new Map<string, number>();
  for (const m of moves) {
    if (m.reason === "ORDER_RESERVED" || m.reason === "ORDER_RELEASED") net.set(m.packageId, (net.get(m.packageId) ?? 0) + m.change);
  }
  for (const [packageId, change] of net) {
    if (change >= 0) continue;
    const pkg = await tx.productPackage.findUnique({ where: { id: packageId }, select: { stock: true } });
    if (!pkg || pkg.stock === null) continue;
    const updated = await tx.productPackage.update({ where: { id: packageId }, data: { stock: { increment: -change } } });
    await tx.inventoryMovement.create({
      data: { packageId, change: -change, stockAfter: updated.stock, reason: "ORDER_RELEASED", orderId, actorId },
    });
  }
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { couponId: true } });
  if (order.couponId) {
    await tx.coupon.updateMany({ where: { id: order.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
  }
}

/**
 * Generic, guarded status transition with history. Optimistic concurrency: the update only applies
 * if the order is still in the status we read, so two admins can't clobber each other.
 */
export async function transitionOrder(
  tx: Tx,
  args: {
    orderId: string;
    from: OrderStatusValue;
    to: OrderStatusValue;
    actorId: string | null;
    note?: string | null;
    customerVisible?: boolean;
    extra?: Prisma.OrderUpdateManyMutationInput;
  },
) {
  if (!canTransition(args.from, args.to)) {
    throw new OrderError(`Cannot change status from ${STATUS_LABELS[args.from]} to ${STATUS_LABELS[args.to]}.`);
  }
  const res = await tx.order.updateMany({
    where: { id: args.orderId, status: args.from },
    data: { status: args.to, ...args.extra },
  });
  if (res.count === 0) throw new OrderError("This order was changed by someone else. Refresh and try again.");
  await tx.orderStatusHistory.create({
    data: {
      orderId: args.orderId,
      fromStatus: args.from,
      toStatus: args.to,
      note: args.note || null,
      customerVisible: args.customerVisible ?? true,
      actorId: args.actorId,
    },
  });
  if (STOCK_RELEASE_STATUSES.includes(args.to)) await releaseOrderReservations(tx, args.orderId, args.actorId);
}

/** Admin: move an order through fulfilment (Processing / Completed / Cancelled ...). */
export async function adminUpdateOrderStatus(args: {
  orderId: string;
  to: OrderStatusValue;
  actorId: string;
  customerNote?: string | null;
  internalNote?: string | null;
}) {
  if (args.to === "PENDING_VERIFICATION" || args.to === "REJECTED" || args.to === "REFUNDED") {
    throw new OrderError("Use the payment verification or refund tools for this status.");
  }
  const order = await db.order.findUniqueOrThrow({ where: { id: args.orderId } });
  const from = order.status as OrderStatusValue;
  if (order.kind === "WALLET_TOPUP" && args.to !== "CANCELLED") {
    throw new OrderError("Wallet top-ups complete by themselves once the payment is confirmed (the money is added to the wallet then).");
  }
  if (args.to === "PAID" && from !== "PROCESSING") {
    throw new OrderError("Orders become Paid only through payment approval.");
  }
  await db.$transaction(async (tx) => {
    const now = new Date();
    await transitionOrder(tx, {
      orderId: order.id,
      from,
      to: args.to,
      actorId: args.actorId,
      note: args.customerNote,
      customerVisible: true,
      extra: {
        ...(args.to === "COMPLETED" ? { completedAt: now } : {}),
        ...(args.to === "CANCELLED" ? { cancelledAt: now } : {}),
        ...(args.customerNote ? { deliveryNote: args.customerNote } : {}),
      },
    });
    if (args.customerNote) {
      await tx.orderNote.create({ data: { orderId: order.id, authorId: args.actorId, visibility: "CUSTOMER", body: args.customerNote } });
    }
    if (args.internalNote) {
      await tx.orderNote.create({ data: { orderId: order.id, authorId: args.actorId, visibility: "INTERNAL", body: args.internalNote } });
    }
    await audit(
      {
        actorId: args.actorId,
        action: "order.status",
        entityType: "Order",
        entityId: order.id,
        summary: `${order.orderNumber}: ${STATUS_LABELS[from]} → ${STATUS_LABELS[args.to]}`,
      },
      tx,
    );
  });
  emit({ type: "order.status_changed", orderId: order.id, orderNumber: order.orderNumber, from, to: args.to });
}

/** Customer: cancel own order before paying. */
export async function customerCancelOrder(orderId: string) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  if (order.status !== "PENDING_PAYMENT") throw new OrderError("Only unpaid orders can be cancelled. Please contact support.");
  await db.$transaction((tx) =>
    transitionOrder(tx, {
      orderId,
      from: "PENDING_PAYMENT",
      to: "CANCELLED",
      actorId: null,
      note: "Cancelled by customer",
      extra: { cancelledAt: new Date() },
    }),
  );
  emit({ type: "order.status_changed", orderId, orderNumber: order.orderNumber, from: "PENDING_PAYMENT", to: "CANCELLED" });
}

export async function addOrderNote(args: { orderId: string; actorId: string; visibility: "INTERNAL" | "CUSTOMER"; body: string }) {
  const order = await db.order.findUniqueOrThrow({ where: { id: args.orderId }, select: { id: true, orderNumber: true } });
  await db.$transaction(async (tx) => {
    await tx.orderNote.create({ data: { orderId: order.id, authorId: args.actorId, visibility: args.visibility, body: args.body } });
    if (args.visibility === "CUSTOMER") await tx.order.update({ where: { id: order.id }, data: { deliveryNote: args.body } });
    await audit(
      { actorId: args.actorId, action: "order.note", entityType: "Order", entityId: order.id, summary: `${args.visibility.toLowerCase()} note on ${order.orderNumber}` },
      tx,
    );
  });
}

/** Manual refund: staff return money outside the site, then record it here. */
export async function recordRefund(args: {
  orderId: string;
  actorId: string;
  amountPaisa: number;
  method: string;
  reference?: string | null;
  reason: string;
}) {
  if (!Number.isInteger(args.amountPaisa) || args.amountPaisa <= 0) throw new OrderError("Refund amount must be positive.");
  // Loaded lazily to avoid a circular import (the wallet module uses this one).
  const { applyWalletChange } = await import("../wallet/service");
  const toWallet = args.method === "wallet";
  const result = await db.$transaction(async (tx) => {
    const order = await tx.order.findUniqueOrThrow({ where: { id: args.orderId }, include: { refunds: true } });
    const status = order.status as OrderStatusValue;
    if (status === "COMPLETED") throw new OrderError("Completed orders can't be refunded.");
    if (!PAID_STATUSES.includes(status) || status === "REFUNDED") {
      throw new OrderError("Only verified (paid) orders that are not fully refunded can be refunded.");
    }
    const already = order.refunds.reduce((s, r) => s + r.amountPaisa, 0);
    if (already + args.amountPaisa > order.totalPaisa) throw new OrderError("Refund exceeds the amount paid for this order.");
    const refund = await tx.refund.create({
      data: {
        orderId: order.id,
        amountPaisa: args.amountPaisa,
        method: args.method,
        reference: args.reference || null,
        reason: args.reason,
        processedById: args.actorId,
      },
    });
    if (order.kind === "WALLET_TOPUP") {
      // The customer gets their top-up money back outside the site: take it out of the wallet first.
      if (toWallet) throw new OrderError("A wallet top-up cannot be refunded to the wallet. Return the money by bank/wallet transfer instead.");
      if (!order.userId) throw new OrderError("This top-up has no customer account.");
      await applyWalletChange(tx, {
        userId: order.userId,
        amountPaisa: -args.amountPaisa,
        type: "TOPUP_REFUND",
        key: `topup-refund:${refund.id}`,
        orderId: order.id,
        note: `Top-up ${order.orderNumber} refunded (${args.method})`,
        actorId: args.actorId,
      });
    } else if (toWallet) {
      if (!order.userId) throw new OrderError("Guest orders cannot be refunded to a wallet (no customer account). Refund by bank/wallet transfer.");
      await applyWalletChange(tx, {
        userId: order.userId,
        amountPaisa: args.amountPaisa,
        type: "REFUND",
        key: `refund:${refund.id}`,
        orderId: order.id,
        note: `Refund for ${order.orderNumber}: ${args.reason}`,
        actorId: args.actorId,
      });
    }
    const full = already + args.amountPaisa === order.totalPaisa;
    if (full) {
      await transitionOrder(tx, { orderId: order.id, from: status, to: "REFUNDED", actorId: args.actorId, note: toWallet ? "Order refunded to your wallet" : "Order refunded", customerVisible: true });
    } else {
      await tx.orderStatusHistory.create({
        data: { orderId: order.id, fromStatus: status, toStatus: status, note: toWallet ? "Partial refund added to your wallet" : "Partial refund recorded", customerVisible: true, actorId: args.actorId },
      });
    }
    await audit(
      {
        actorId: args.actorId,
        action: "refund.record",
        entityType: "Order",
        entityId: order.id,
        summary: `Refund NPR ${(args.amountPaisa / 100).toFixed(2)} on ${order.orderNumber} (${full ? "full" : "partial"})`,
        metadata: { refundId: refund.id, method: args.method },
      },
      tx,
    );
    return { order, full };
  });
  emit({ type: "order.refunded", orderId: result.order.id, orderNumber: result.order.orderNumber, amountPaisa: args.amountPaisa });
}

/** A non-manual method can only be chosen when the server actually has working gateway keys. */
async function isGatewayMethodUsable(provider: string) {
  if (provider === APINEPAL_PROVIDER_ID) return getApiNepalConfig() !== null;
  return false;
}
