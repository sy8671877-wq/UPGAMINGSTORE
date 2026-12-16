import "server-only";
import { db, type Tx } from "../db";
import { audit } from "../audit";
import { emit } from "../events";
import { Prisma, type WalletTransactionType } from "@/generated/prisma/client";
import { OrderError, transitionOrder, uniqueOrderNumber } from "../orders/service";
import { getApiNepalConfig, APINEPAL_PROVIDER_ID } from "../payments/apinepal";
import {
  WALLET_MAX_BALANCE_PAISA,
  WALLET_MAX_ADJUST_PAISA,
  WALLET_HARD_MAX_BALANCE_PAISA,
  WALLET_MAX_OPEN_TOPUPS,
  WALLET_MAX_TOPUP_PAISA,
  WALLET_METHOD_CODE,
  WALLET_MIN_TOPUP_PAISA,
  WALLET_PROVIDER_ID,
} from "@/domain/wallet";
import { formatNpr } from "@/lib/money";

/**
 * Store-credit wallet.
 *
 * Rules that keep the money right:
 *  - The balance only changes through `applyWalletChange`, which (in ONE transaction) locks the user
 *    row, writes an append-only ledger row and moves the balance. Ledger sum == balance, always.
 *  - Every business event has a unique ledger `key` ("topup:<orderId>", "purchase:<orderId>",
 *    "refund:<refundId>" …), so retries, double clicks and concurrent requests apply it at most once.
 *  - A database CHECK constraint makes a negative balance impossible.
 *  - Top-ups are ordinary orders of kind WALLET_TOPUP, so they are paid and verified exactly like
 *    any other order (online via APINepal, or QR screenshot approved by staff). Money is credited
 *    only once the order is PAID. Top-ups are not revenue; spending the wallet on an order is.
 */

export class WalletError extends OrderError {}

type Change = {
  userId: string;
  amountPaisa: number; // signed
  type: WalletTransactionType;
  key: string;
  orderId?: string | null;
  note?: string | null;
  actorId?: string | null;
};

/** Applies one balance change inside `tx`. Returns null when this `key` was already applied. */
export async function applyWalletChange(tx: Tx, c: Change) {
  if (!Number.isInteger(c.amountPaisa) || c.amountPaisa === 0) throw new WalletError("Amount must be a non-zero whole number of paisa.");
  // Serialise all wallet changes of this customer (prevents double spending under concurrency).
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${c.userId} FOR UPDATE`;
  if (await tx.walletTransaction.findUnique({ where: { key: c.key }, select: { id: true } })) return null;
  if (c.amountPaisa < 0) {
    const res = await tx.user.updateMany({
      where: { id: c.userId, walletBalancePaisa: { gte: -c.amountPaisa } },
      data: { walletBalancePaisa: { decrement: -c.amountPaisa } },
    });
    if (res.count === 0) throw new WalletError("Not enough wallet balance.");
  } else {
    await tx.user.update({ where: { id: c.userId }, data: { walletBalancePaisa: { increment: c.amountPaisa } } });
  }
  const { walletBalancePaisa } = await tx.user.findUniqueOrThrow({ where: { id: c.userId }, select: { walletBalancePaisa: true } });
  return tx.walletTransaction.create({
    data: {
      userId: c.userId,
      type: c.type,
      amountPaisa: c.amountPaisa,
      balanceAfterPaisa: walletBalancePaisa,
      key: c.key,
      orderId: c.orderId ?? null,
      note: c.note?.slice(0, 300) ?? null,
      actorId: c.actorId ?? null,
    },
  });
}

/** Wallet payment method row (admins can switch it off in Admin → Payments). */
export async function getWalletMethod() {
  return db.paymentMethod.findFirst({ where: { code: WALLET_METHOD_CODE, provider: WALLET_PROVIDER_ID } });
}

export async function isWalletEnabled() {
  return !!(await getWalletMethod())?.isActive;
}

// ───────────────────────────── Top-ups ─────────────────────────────

/** Customer starts adding money: creates an unpaid WALLET_TOPUP order, paid on the normal order page. */
export async function createWalletTopup(input: { userId: string; amountPaisa: number; phone: string; idempotencyKey: string }) {
  const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.userId !== input.userId || existing.kind !== "WALLET_TOPUP") throw new WalletError("Duplicate request. Please refresh and try again.");
    return existing;
  }
  if (!(await isWalletEnabled())) throw new WalletError("The wallet is not available right now.");
  const amount = input.amountPaisa;
  if (!Number.isInteger(amount) || amount % 100 !== 0) throw new WalletError("Enter a whole rupee amount.");
  if (amount < WALLET_MIN_TOPUP_PAISA) throw new WalletError(`The minimum is ${formatNpr(WALLET_MIN_TOPUP_PAISA)}.`);
  if (amount > WALLET_MAX_TOPUP_PAISA) throw new WalletError(`The maximum per top-up is ${formatNpr(WALLET_MAX_TOPUP_PAISA)}.`);

  const user = await db.user.findUniqueOrThrow({ where: { id: input.userId } });
  if (!user.isActive) throw new WalletError("Your account is disabled.");
  if (user.walletBalancePaisa + amount > WALLET_MAX_BALANCE_PAISA) {
    throw new WalletError(`A wallet can hold at most ${formatNpr(WALLET_MAX_BALANCE_PAISA)}. You can add up to ${formatNpr(Math.max(0, WALLET_MAX_BALANCE_PAISA - user.walletBalancePaisa))} now.`);
  }
  const open = await db.order.count({ where: { userId: user.id, kind: "WALLET_TOPUP", status: { in: ["PENDING_PAYMENT", "PENDING_VERIFICATION"] } } });
  if (open >= WALLET_MAX_OPEN_TOPUPS) throw new WalletError("You already have unpaid top-ups. Pay or cancel them first (see your wallet history).");

  // Pay online when the gateway is ready, otherwise by QR + screenshot.
  const methods = await db.paymentMethod.findMany({ where: { isActive: true, provider: { not: WALLET_PROVIDER_ID } }, orderBy: { sortOrder: "asc" } });
  const online = getApiNepalConfig() ? methods.find((m) => m.provider === APINEPAL_PROVIDER_ID) : undefined;
  const method = online ?? methods.find((m) => m.isManual);
  if (!method) throw new WalletError("No payment method is available right now. Please contact support.");

  try {
    const order = await db.$transaction(async (tx) => {
      const orderNumber = await uniqueOrderNumber(tx);
      return tx.order.create({
        data: {
          kind: "WALLET_TOPUP",
          orderNumber,
          idempotencyKey: input.idempotencyKey,
          userId: user.id,
          customerName: user.name,
          customerEmail: user.email,
          customerPhone: input.phone,
          status: "PENDING_PAYMENT",
          subtotalPaisa: amount,
          totalPaisa: amount,
          paymentMethod: method.code,
          statusHistory: { create: { toStatus: "PENDING_PAYMENT", note: `Add ${formatNpr(amount)} to wallet`, customerVisible: true } },
        },
      });
    });
    emit({ type: "order.created", orderId: order.id, orderNumber: order.orderNumber });
    return order;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again && again.userId === input.userId) return again;
    }
    throw err;
  }
}

/**
 * Credits a PAID top-up to its owner's wallet and completes it. Called right after the payment is
 * confirmed and again by the background check (in case the server stopped in between). Idempotent.
 */
export async function creditWalletTopup(orderId: string): Promise<boolean> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order || order.kind !== "WALLET_TOPUP" || order.status !== "PAID" || !order.userId) return false;
  const userId = order.userId;
  try {
    const credited = await db.$transaction(async (tx) => {
      const row = await applyWalletChange(tx, {
        userId,
        amountPaisa: order.totalPaisa,
        type: "TOPUP",
        key: `topup:${order.id}`,
        orderId: order.id,
        note: `Top-up ${order.orderNumber}`,
      });
      const message = `${formatNpr(order.totalPaisa)} added to your wallet.${row ? ` New balance: ${formatNpr(row.balanceAfterPaisa)}.` : ""}`;
      await transitionOrder(tx, {
        orderId: order.id,
        from: "PAID",
        to: "COMPLETED",
        actorId: null,
        note: message,
        extra: { completedAt: new Date(), deliveryNote: message },
      });
      await audit({ actorId: null, action: "wallet.topup", entityType: "Order", entityId: order.id, summary: `${order.orderNumber}: ${formatNpr(order.totalPaisa)} credited to ${order.customerEmail}'s wallet` }, tx);
      return !!row;
    });
    emit({ type: "order.status_changed", orderId: order.id, orderNumber: order.orderNumber, from: "PAID", to: "COMPLETED" });
    return credited;
  } catch (err) {
    if (err instanceof OrderError) return false; // someone else completed it first
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  }
}

/** Background safety net: paid top-ups that were not credited yet (e.g. the server restarted). */
export async function creditPaidTopups(limit = 20) {
  const rows = await db.order.findMany({ where: { kind: "WALLET_TOPUP", status: "PAID" }, select: { id: true }, take: limit });
  let n = 0;
  for (const r of rows) if (await creditWalletTopup(r.id)) n++;
  return n;
}

// ───────────────────────────── Paying with the wallet ─────────────────────────────

/** Pays an unpaid order of the signed-in customer from their wallet. The order becomes PAID at once. */
export async function payOrderFromWallet(args: { orderId: string; userId: string }) {
  const method = await getWalletMethod();
  if (!method?.isActive) throw new WalletError("Paying from the wallet is not available right now.");
  const order = await db.order.findUniqueOrThrow({ where: { id: args.orderId } });
  if (order.kind !== "PURCHASE") throw new WalletError("A wallet top-up cannot be paid from the wallet.");
  if (!order.userId || order.userId !== args.userId) throw new WalletError("You can only pay your own orders from your wallet.");
  if (order.status !== "PENDING_PAYMENT") throw new WalletError(order.status === "PENDING_VERIFICATION" ? "A payment for this order is already being checked." : "This order is not awaiting payment.");

  const payment = await db.$transaction(async (tx) => {
    const row = await applyWalletChange(tx, {
      userId: args.userId,
      amountPaisa: -order.totalPaisa,
      type: "PURCHASE",
      key: `purchase:${order.id}`,
      orderId: order.id,
      note: `Order ${order.orderNumber}`,
    });
    if (!row) throw new WalletError("This order was already paid from your wallet.");
    const payment = await tx.paymentRecord.create({
      data: {
        orderId: order.id,
        methodCode: WALLET_METHOD_CODE,
        provider: WALLET_PROVIDER_ID,
        amountPaisa: order.totalPaisa,
        transactionReference: row.id,
        paidAt: new Date(),
        status: "APPROVED",
        verifiedAt: new Date(),
        adminNote: `Paid from wallet (balance after: ${formatNpr(row.balanceAfterPaisa)})`,
      },
    });
    await transitionOrder(tx, { orderId: order.id, from: "PENDING_PAYMENT", to: "PENDING_VERIFICATION", actorId: null, note: "Paid from wallet", customerVisible: false });
    await transitionOrder(tx, {
      orderId: order.id,
      from: "PENDING_VERIFICATION",
      to: "PAID",
      actorId: null,
      note: `Paid from wallet (${formatNpr(order.totalPaisa)})`,
      extra: { paymentVerifiedAt: new Date(), paymentMethod: WALLET_METHOD_CODE },
    });
    await audit(
      { actorId: null, action: "payment.wallet", entityType: "Order", entityId: order.id, summary: `${order.orderNumber} paid from wallet by ${order.customerEmail} (${formatNpr(order.totalPaisa)})`, metadata: { walletTransactionId: row.id } },
      tx,
    );
    return payment;
  });
  emit({ type: "payment.approved", orderId: order.id, orderNumber: order.orderNumber, paymentId: payment.id });
  emit({ type: "order.status_changed", orderId: order.id, orderNumber: order.orderNumber, from: "PENDING_PAYMENT", to: "PAID" });
  // Imported lazily: payments/service imports this module.
  const { dispatchFulfillment } = await import("../payments/service");
  await dispatchFulfillment(order.id);
  return payment;
}

// ───────────────────────────── Staff tools ─────────────────────────────

/** Staff credit (+) or debit (−) with a reason. `nonce` makes a resubmitted form apply once. */
export async function adjustWallet(args: { userId: string; amountPaisa: number; reason: string; actorId: string; nonce: string }) {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(args.nonce)) throw new WalletError("Reload the page and try again.");
  if (Math.abs(args.amountPaisa) > WALLET_MAX_ADJUST_PAISA) throw new WalletError(`One adjustment can be at most ${formatNpr(WALLET_MAX_ADJUST_PAISA)}.`);
  const user = await db.user.findUniqueOrThrow({ where: { id: args.userId }, select: { email: true, walletBalancePaisa: true } });
  if (user.walletBalancePaisa + args.amountPaisa > WALLET_HARD_MAX_BALANCE_PAISA) throw new WalletError(`A wallet can't hold more than ${formatNpr(WALLET_HARD_MAX_BALANCE_PAISA)}.`);
  return db.$transaction(async (tx) => {
    const row = await applyWalletChange(tx, {
      userId: args.userId,
      amountPaisa: args.amountPaisa,
      type: "ADJUSTMENT",
      key: `adjust:${args.nonce}`,
      note: args.reason,
      actorId: args.actorId,
    });
    if (!row) throw new WalletError("This adjustment was already applied. Reload the page to make another one.");
    await audit(
      {
        actorId: args.actorId,
        action: "wallet.adjust",
        entityType: "User",
        entityId: args.userId,
        summary: `Wallet ${args.amountPaisa > 0 ? "credit" : "debit"} ${formatNpr(Math.abs(args.amountPaisa))} for ${user.email}: ${args.reason}`,
        metadata: { walletTransactionId: row.id, balanceAfterPaisa: row.balanceAfterPaisa },
      },
      tx,
    );
    return row;
  });
}

export async function getWalletOverview(userId: string, take = 50) {
  const [user, transactions, openTopups] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { walletBalancePaisa: true } }),
    db.walletTransaction.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take, include: { order: { select: { orderNumber: true } } } }),
    db.order.findMany({
      where: { userId, kind: "WALLET_TOPUP", status: { in: ["PENDING_PAYMENT", "PENDING_VERIFICATION"] } },
      orderBy: { createdAt: "desc" },
      select: { orderNumber: true, totalPaisa: true, status: true, createdAt: true },
    }),
  ]);
  return { balancePaisa: user.walletBalancePaisa, transactions, openTopups };
}
