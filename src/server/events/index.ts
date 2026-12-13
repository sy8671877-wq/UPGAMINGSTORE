import "server-only";
import { db } from "../db";
import { env } from "../env";
import { STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import { emailTransport } from "./notifications";
import { subscribe } from "./bus";

export { emit } from "./bus";

let registered = false;

/** Registers default subscribers once per process. Customer emails are sent only when SMTP is configured. */
export function registerEventHandlers() {
  if (registered) return;
  registered = true;
  subscribe(async (event) => {
    if (event.type !== "order.status_changed" && event.type !== "order.created") return;
    const order = await db.order.findUnique({ where: { id: event.orderId }, select: { customerEmail: true, orderNumber: true, status: true } });
    if (!order) return;
    const label = STATUS_LABELS[order.status as OrderStatusValue];
    await emailTransport().send({
      to: order.customerEmail,
      subject: `Order ${order.orderNumber}: ${label}`,
      text: `Your UP Gaming Store order ${order.orderNumber} is now: ${label}.\n\nTrack it any time: ${env.appUrl}/track?order=${order.orderNumber}`,
    });
  });
}
