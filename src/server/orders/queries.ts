import "server-only";
import { db } from "../db";

/** Customer-safe view of an order: no costs, no internal notes, no staff identities. */
export async function getCustomerOrder(orderNumber: string) {
  return db.order.findUnique({
    where: { orderNumber },
    select: {
      id: true,
      userId: true,
      kind: true,
      apiKeyId: true,
      orderNumber: true,
      status: true,
      customerName: true,
      customerEmail: true,
      customerPhone: true,
      subtotalPaisa: true,
      discountPaisa: true,
      totalPaisa: true,
      couponCode: true,
      paymentMethod: true,
      deliveryNote: true,
      createdAt: true,
      completedAt: true,
      review: { select: { rating: true, comment: true, isHidden: true } },
      items: { select: { id: true, productName: true, packageName: true, unitPricePaisa: true, quantity: true, lineTotalPaisa: true, fieldValues: true, fulfillmentMode: true } },
      statusHistory: { where: { customerVisible: true }, orderBy: { createdAt: "asc" }, select: { id: true, toStatus: true, note: true, createdAt: true } },
      notes: { where: { visibility: "CUSTOMER" }, orderBy: { createdAt: "desc" }, select: { id: true, body: true, createdAt: true } },
      payments: {
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, transactionReference: true, rejectionReason: true, createdAt: true, amountPaisa: true },
      },
      refunds: { select: { amountPaisa: true, createdAt: true } },
    },
  });
}
export type CustomerOrder = NonNullable<Awaited<ReturnType<typeof getCustomerOrder>>>;
