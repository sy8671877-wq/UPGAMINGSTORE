import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";

/** One delivered order as the public strip shows it: no order number, ID, contact or price. */
export type RecentDelivery = {
  /** A one-way hash of the order id, only used as a list key. */
  id: string;
  /** "S***": first letter of the customer's first name only. */
  who: string;
  /** e.g. "100 Diamonds" or "2× 100 Diamonds" */
  what: string;
  product: string;
  productSlug: string;
  /** ISO time the order was completed. */
  at: string;
};

const WINDOW_DAYS = 14;
const LIMIT = 20;
const CACHE_MS = 30_000;

/** "Sita Sharma" → "S***". Anything without a letter or digit becomes "A customer". */
export function maskName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  const ch = [...first].find((c) => /[\p{L}\p{N}]/u.test(c));
  return ch ? `${ch.toUpperCase()}***` : "A customer";
}

/** Stable list key that cannot be turned back into the order id. */
export function publicDeliveryId(orderId: string): string {
  return createHash("sha256").update(`recent-delivery:${orderId}`).digest("hex").slice(0, 16);
}

let cache: { at: number; data: RecentDelivery[] } | null = null;

/**
 * Real, completed purchase orders from the last two weeks, newest first. Wallet top-ups and
 * reseller orders are left out. Nothing is made up: with no deliveries the list is empty.
 */
export async function getRecentDeliveries(now = Date.now()): Promise<RecentDelivery[]> {
  if (cache && now - cache.at < CACHE_MS) return cache.data;
  const orders = await db.order.findMany({
    where: {
      kind: "PURCHASE",
      status: "COMPLETED",
      resellerPricing: false,
      completedAt: { gte: new Date(now - WINDOW_DAYS * 86_400_000) },
    },
    orderBy: { completedAt: "desc" },
    take: LIMIT,
    select: {
      id: true,
      customerName: true,
      completedAt: true,
      items: {
        take: 1,
        orderBy: { createdAt: "asc" },
        select: { packageName: true, productName: true, quantity: true, product: { select: { slug: true, status: true } } },
      },
    },
  });
  const data = orders.flatMap((o) => {
    const item = o.items[0];
    // A product that was hidden or archived since is not advertised.
    if (!item || !o.completedAt || item.product.status !== "ACTIVE") return [];
    return [
      {
        id: publicDeliveryId(o.id),
        who: maskName(o.customerName),
        what: `${item.quantity > 1 ? `${item.quantity}× ` : ""}${item.packageName}`,
        product: item.productName,
        productSlug: item.product.slug,
        at: o.completedAt.toISOString(),
      },
    ];
  });
  cache = { at: now, data };
  return data;
}

/** For tests: forget the cached list. */
export function clearRecentDeliveriesCache() {
  cache = null;
}
