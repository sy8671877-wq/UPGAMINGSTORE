import "server-only";

// In-process domain events. Today they only feed notifications; tomorrow a webhook dispatcher,
// supplier auto-fulfilment worker or SMS sender can subscribe without touching order/payment code.
export type DomainEvent =
  | { type: "order.created"; orderId: string; orderNumber: string }
  | { type: "payment.submitted"; orderId: string; orderNumber: string; paymentId: string }
  | { type: "payment.approved"; orderId: string; orderNumber: string; paymentId: string }
  | { type: "payment.rejected"; orderId: string; orderNumber: string; paymentId: string; reason: string }
  | { type: "order.status_changed"; orderId: string; orderNumber: string; from: string; to: string }
  | { type: "order.refunded"; orderId: string; orderNumber: string; amountPaisa: number };

type Handler = (event: DomainEvent) => Promise<void> | void;
const handlers: Handler[] = [];

export function subscribe(handler: Handler) {
  handlers.push(handler);
}

/** Fire-and-forget: handlers must never break the business operation that emitted the event. */
export function emit(event: DomainEvent) {
  for (const h of handlers) {
    Promise.resolve()
      .then(() => h(event))
      .catch((err) => console.error(`[events] handler failed for ${event.type}`, err));
  }
}
