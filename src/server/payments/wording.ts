import "server-only";
import { cache } from "react";
import { db } from "@/server/db";
import { SUPPLIERS } from "@/server/fulfillment/suppliers";
import { getStorePaymentSummary } from "./summary";

/**
 * Storefront sentences about paying and delivery, built from what is switched on right now,
 * so the footer, About page and search descriptions never promise something checkout does not do.
 *  - online gateway (APINepal): Fonepay QR, eSewa or Khalti, confirmed automatically
 *  - manual Fonepay QR: the customer uploads a screenshot and the team checks it
 *  - automatic delivery: only when Botuwa or Karauti is configured and an active product uses it
 */
export const getPaymentWording = cache(async () => {
  const ready = Object.values(SUPPLIERS).filter((sup) => sup.configured()).map((sup) => sup.id);
  const [pay, autoProducts] = await Promise.all([
    getStorePaymentSummary(),
    ready.length
      ? db.product.count({ where: { status: "ACTIVE", fulfillmentMode: "AUTOMATIC", fulfillmentProvider: { in: ready }, category: { isActive: true } } })
      : Promise.resolve(0),
  ]);
  const { hasOnline, hasManual } = pay;
  const autoDelivery = autoProducts > 0;

  /** e.g. "Pay online with Fonepay QR, eSewa or Khalti." */
  const payWith = hasOnline ? "Pay online with Fonepay QR, eSewa or Khalti." : hasManual ? "Pay with Fonepay QR." : "";

  /** How a payment gets confirmed. */
  const confirmation =
    hasOnline && hasManual
      ? "Online payments are confirmed automatically; QR payment screenshots are checked by our team."
      : hasOnline
        ? "Payments are confirmed automatically."
        : hasManual
          ? "Every payment is checked by our team before delivery."
          : "";

  /** How an order gets delivered. */
  const delivery = autoDelivery
    ? "Many top-ups are delivered automatically; the rest are delivered by our team."
    : "Every order is delivered by our team.";

  /** One short line for the footer. */
  const footer = hasOnline
    ? `Pay with Fonepay QR, eSewa or Khalti, confirmed automatically${hasManual ? " (QR screenshots are checked by our team)" : ""}.`
    : hasManual
      ? "Fonepay QR payments, checked by our team before delivery."
      : "";

  return { hasOnline, hasManual, autoDelivery, payWith, confirmation, delivery, footer };
});
export type PaymentWording = Awaited<ReturnType<typeof getPaymentWording>>;
