"use server";
import { cancelStalePendingOrders } from "@/server/orders/auto-cancel";
import { z } from "zod";
import { adminAction, AdminError, bool, optStr, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { approvePayment, rejectPayment } from "@/server/payments/service";
import { addOrderNote, adminUpdateOrderStatus, recordRefund } from "@/server/orders/service";
import { ORDER_STATUSES, type OrderStatusValue } from "@/domain/order-status";
import { nprToPaisa } from "@/lib/money";
import { audit } from "@/server/audit";
import type { FormState } from "@/lib/validation";

export async function approvePaymentAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PAYMENTS_VERIFY, async (user) => {
    if (!bool(fd, "confirmed")) throw new AdminError("Tick the box to confirm you verified the money arrived in your account.");
    await approvePayment({ paymentId: str(fd, "paymentId"), actorId: user.id, note: optStr(fd, "note") });
    return "Payment approved. The order is now Paid and ready for delivery.";
  });
}

export async function rejectPaymentAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PAYMENTS_VERIFY, async (user) => {
    const reason = str(fd, "reason");
    if (reason.length < 3) throw new AdminError("Enter a reason the customer will see.");
    await rejectPayment({ paymentId: str(fd, "paymentId"), actorId: user.id, reason: reason.slice(0, 300), allowResubmit: bool(fd, "allowResubmit"), internalNote: optStr(fd, "internalNote") });
    return "Payment rejected.";
  });
}

export async function updateOrderStatusAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const to = str(fd, "status") as OrderStatusValue;
    if (!ORDER_STATUSES.includes(to)) throw new AdminError("Choose a status.");
    await adminUpdateOrderStatus({ orderId: str(fd, "orderId"), to, actorId: user.id, customerNote: optStr(fd, "customerNote")?.slice(0, 2000), internalNote: optStr(fd, "internalNote")?.slice(0, 2000) });
    return "Order status updated.";
  });
}

export async function addNoteAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const body = str(fd, "body");
    if (!body) throw new AdminError("Write a note first.");
    const visibility = str(fd, "visibility") === "CUSTOMER" ? "CUSTOMER" : "INTERNAL";
    await addOrderNote({ orderId: str(fd, "orderId"), actorId: user.id, visibility, body: body.slice(0, 2000) });
    return visibility === "CUSTOMER" ? "Note added — the customer can see it." : "Internal note added.";
  });
}

const refundSchema = z.object({ amount: z.string().min(1), method: z.string().min(2).max(60), reason: z.string().min(3).max(500) });

export async function refundAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.REFUNDS_MANAGE, async (user) => {
    const toWallet = str(fd, "refundTo") === "wallet";
    if (!toWallet && str(fd, "method").toLowerCase() === "wallet") throw new AdminError("To refund into the customer's wallet, choose “Customer's wallet” under Refund to.");
    const data = refundSchema.parse({ amount: str(fd, "amount"), method: toWallet ? "wallet" : str(fd, "method"), reason: str(fd, "reason") });
    let amountPaisa: number;
    try {
      amountPaisa = nprToPaisa(data.amount);
    } catch {
      throw new AdminError("Enter a valid refund amount, e.g. 450 or 450.50.");
    }
    await recordRefund({ orderId: str(fd, "orderId"), actorId: user.id, amountPaisa, method: data.method, reference: optStr(fd, "reference"), reason: data.reason });
    return "Refund recorded.";
  });
}

/** Manual housekeeping: cancel unpaid orders older than N hours now (the same check runs by itself at 48 h). */
export async function cancelStaleOrdersAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const hours = Math.max(1, Math.min(720, Number(str(fd, "hours")) || 24));
    const r = await cancelStalePendingOrders({ hours, actorId: user.id, limit: 1000 });
    await audit({ actorId: user.id, action: "order.cancel_stale", entityType: "Order", summary: `Cancelled ${r.cancelled.length} unpaid order(s) older than ${hours}h`, metadata: { cancelled: r.cancelled, skipped: r.skipped } });
    const skipped = r.skipped.length ? ` ${r.skipped.length} skipped (online payment to check: ${r.skipped.join(", ")}).` : "";
    return `Cancelled ${r.cancelled.length} unpaid order(s) older than ${hours}h.${skipped}`;
  });
}
