// Single source of truth for the order lifecycle.
//   PENDING_PAYMENT → PENDING_VERIFICATION → PAID → PROCESSING → COMPLETED
// Side exits: REJECTED, CANCELLED, REFUNDED.
export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PENDING_VERIFICATION",
  "PAID",
  "PROCESSING",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
  "REFUNDED",
] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderStatusValue, OrderStatusValue[]> = {
  PENDING_PAYMENT: ["PENDING_VERIFICATION", "CANCELLED"],
  // PAID / REJECTED only via the payment verification actions; PENDING_PAYMENT = "ask customer to resubmit"
  PENDING_VERIFICATION: ["PAID", "REJECTED", "PENDING_PAYMENT", "CANCELLED"],
  PAID: ["PROCESSING", "COMPLETED", "REFUNDED"],
  PROCESSING: ["COMPLETED", "PAID", "REFUNDED"],
  COMPLETED: [], // delivered: final, can't be refunded (store rule)
  REJECTED: ["PENDING_PAYMENT"],
  CANCELLED: [],
  REFUNDED: [],
};

export function canTransition(from: OrderStatusValue, to: OrderStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

export function allowedNextStatuses(from: OrderStatusValue): OrderStatusValue[] {
  return TRANSITIONS[from];
}

/** Statuses an admin may set from the generic "update status" control (payment decisions have their own flow). */
export const MANUAL_STATUS_TARGETS: OrderStatusValue[] = ["PROCESSING", "COMPLETED", "PAID", "CANCELLED"];

/** Orders whose payment has been verified by staff (counted as revenue). */
export const PAID_STATUSES: OrderStatusValue[] = ["PAID", "PROCESSING", "COMPLETED", "REFUNDED"];

/** Stock is released back when an order ends in one of these without delivery. */
export const STOCK_RELEASE_STATUSES: OrderStatusValue[] = ["REJECTED", "CANCELLED"];

export const STATUS_LABELS: Record<OrderStatusValue, string> = {
  PENDING_PAYMENT: "Pending Payment",
  PENDING_VERIFICATION: "Pending Verification",
  PAID: "Paid",
  PROCESSING: "Processing",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

export const STATUS_DESCRIPTIONS: Record<OrderStatusValue, string> = {
  PENDING_PAYMENT: "Waiting for your payment.",
  PENDING_VERIFICATION: "We received your payment proof. Our team is verifying it.",
  PAID: "Payment confirmed. Your order is in the delivery queue.",
  PROCESSING: "Our team is delivering your top-up now.",
  COMPLETED: "Delivered. Enjoy your game!",
  REJECTED: "The payment could not be verified. Contact support if you believe this is a mistake.",
  CANCELLED: "This order was cancelled.",
  REFUNDED: "This order has been refunded.",
};

export const CUSTOMER_TIMELINE: OrderStatusValue[] = ["PENDING_PAYMENT", "PENDING_VERIFICATION", "PAID", "PROCESSING", "COMPLETED"];
