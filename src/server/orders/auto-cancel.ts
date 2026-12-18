import "server-only";
import { db } from "../db";
import { audit } from "../audit";
import { emit } from "../events";
import { syncGatewayPayment } from "../payments/gateway";
import { transitionOrder } from "./service";

/** Unpaid orders are cancelled automatically after this many hours in "Pending Payment". */
export const AUTO_CANCEL_HOURS = 48;

export type StaleCancelResult = { checked: number; cancelled: string[]; skipped: string[] };

/**
 * Cancels orders that have waited in PENDING_PAYMENT for longer than `hours`, releasing reserved stock
 * and the coupon use. Only PENDING_PAYMENT is touched: an order with an uploaded payment screenshot is
 * in PENDING_VERIFICATION and only staff can approve or reject it.
 *
 * The clock starts when the order last ENTERED Pending Payment (a rejected screenshot with "allow
 * resubmit" restarts it), not when it was placed. Online (APINepal) payments are re-checked first:
 * an order whose payment went through is never cancelled, and one with a session started inside the
 * window is left alone. If a payment still arrives after cancelling, the gateway sync flags it for
 * staff review (it is never lost or applied to a cancelled order).
 */
export async function cancelStalePendingOrders(opts: { hours?: number; actorId?: string | null; limit?: number; orderIds?: string[] } = {}): Promise<StaleCancelResult> {
  const hours = opts.hours ?? AUTO_CANCEL_HOURS;
  const actorId = opts.actorId ?? null;
  const cutoff = new Date(Date.now() - hours * 3600_000);
  const candidates = await db.order.findMany({
    where: {
      status: "PENDING_PAYMENT",
      createdAt: { lt: cutoff },
      ...(opts.orderIds ? { id: { in: opts.orderIds } } : {}),
      payments: { none: { status: "SUBMITTED" } },
    },
    orderBy: { createdAt: "asc" },
    take: opts.limit ?? 200,
    select: {
      id: true,
      orderNumber: true,
      statusHistory: { where: { toStatus: "PENDING_PAYMENT" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      gatewayPayments: { where: { status: "PENDING" }, select: { id: true, createdAt: true } },
    },
  });

  const result: StaleCancelResult = { checked: candidates.length, cancelled: [], skipped: [] };
  for (const o of candidates) {
    const since = o.statusHistory[0]?.createdAt;
    if (since && since >= cutoff) continue; // back in Pending Payment only recently
    if (o.gatewayPayments.some((g) => g.createdAt >= cutoff)) continue; // customer started paying online inside the window

    let safe = true;
    for (const g of o.gatewayPayments) {
      try {
        const r = await syncGatewayPayment(g.id);
        if (r === "paid" || r === "needs_review" || r === "already_processed") safe = false;
      } catch (err) {
        // Gateway unreachable or not configured: try again on a later run rather than guess.
        console.error("[auto-cancel] gateway check failed", o.orderNumber, err instanceof Error ? err.message : err);
        safe = false;
      }
    }
    if (!safe) {
      result.skipped.push(o.orderNumber);
      continue;
    }

    const note = `Cancelled automatically: not paid within ${hours} hours`;
    const done = await db
      .$transaction(async (tx) => {
        await transitionOrder(tx, { orderId: o.id, from: "PENDING_PAYMENT", to: "CANCELLED", actorId, note, extra: { cancelledAt: new Date() } });
        await audit(
          { actorId, action: "order.auto_cancel", entityType: "Order", entityId: o.id, summary: `${o.orderNumber}: ${note}`, metadata: { hours } },
          tx,
        );
        return true;
      })
      .catch(() => false); // changed meanwhile (paid, screenshot uploaded, cancelled by customer)
    if (done) {
      result.cancelled.push(o.orderNumber);
      emit({ type: "order.status_changed", orderId: o.id, orderNumber: o.orderNumber, from: "PENDING_PAYMENT", to: "CANCELLED" });
    } else {
      result.skipped.push(o.orderNumber);
    }
  }
  return result;
}

const g = globalThis as typeof globalThis & { __upgLastAutoCancel?: number };
const AUTO_CANCEL_EVERY_MS = 10 * 60_000;

/** Called from the background loop; runs at most every 10 minutes. */
export async function autoCancelStaleOrders() {
  const now = Date.now();
  if (g.__upgLastAutoCancel && now - g.__upgLastAutoCancel < AUTO_CANCEL_EVERY_MS) return null;
  g.__upgLastAutoCancel = now;
  const r = await cancelStalePendingOrders();
  if (r.cancelled.length) console.log(`[auto-cancel] cancelled ${r.cancelled.length} unpaid order(s) older than ${AUTO_CANCEL_HOURS}h: ${r.cancelled.join(", ")}`);
  return r;
}
