import "server-only";
import { db } from "../db";
import { audit } from "../audit";

export class ReviewError extends Error {}

export const REVIEW_COMMENT_MAX = 500;

/** "Sita Sharma" → "Sita S."; "Ram" → "Ram". Never the full name, email or phone. */
export function reviewDisplayName(name: string): string {
  const parts = name.replace(/[\u0000-\u001f<>]/g, "").trim().split(/\s+/).filter(Boolean);
  const first = (parts[0] ?? "").slice(0, 20);
  if (!/[\p{L}\p{N}]/u.test(first)) return "Customer";
  const last = parts.length > 1 ? [...parts[parts.length - 1]!].find((c) => /[\p{L}\p{N}]/u.test(c)) : undefined;
  return last ? `${first} ${last.toUpperCase()}.` : first;
}

export function cleanComment(raw: string | null | undefined): string | null {
  const s = (raw ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return s ? s.slice(0, REVIEW_COMMENT_MAX) : null;
}

/** Whether this order can be reviewed now: a completed purchase with no review yet. */
export function reviewable(order: { kind: string; status: string; apiKeyId?: string | null }) {
  return order.kind === "PURCHASE" && order.status === "COMPLETED" && !order.apiKeyId;
}

/**
 * Saves the customer's review of a completed order. The caller has already checked that the person
 * is the order's own customer. One review per order: a second attempt is refused.
 */
export async function submitReview(args: { orderId: string; rating: number; comment?: string | null }) {
  const rating = Math.round(Number(args.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) throw new ReviewError("Choose from 1 to 5 stars.");
  const order = await db.order.findUnique({
    where: { id: args.orderId },
    select: {
      id: true, kind: true, status: true, apiKeyId: true, userId: true, customerName: true,
      items: { orderBy: { id: "asc" }, take: 1, select: { productId: true } },
      review: { select: { id: true } },
    },
  });
  if (!order) throw new ReviewError("Order not found.");
  if (!reviewable(order)) throw new ReviewError("You can review an order once it has been delivered.");
  if (order.review) throw new ReviewError("You have already reviewed this order. Thank you!");
  const productId = order.items[0]?.productId;
  if (!productId) throw new ReviewError("This order has nothing to review.");
  try {
    return await db.review.create({
      data: { orderId: order.id, productId, userId: order.userId, rating, comment: cleanComment(args.comment), displayName: reviewDisplayName(order.customerName) },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ReviewError("You have already reviewed this order. Thank you!");
    throw err;
  }
}

export type PublicReview = { id: string; rating: number; comment: string | null; displayName: string; createdAt: Date; packageName: string | null };

/** Visible reviews of a product (newest first) and the average over all visible ones. */
export async function getProductReviews(productId: string, take = 20) {
  const where = { productId, isHidden: false };
  const [rows, agg] = await Promise.all([
    db.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true, rating: true, comment: true, displayName: true, createdAt: true,
        order: { select: { items: { where: { productId }, take: 1, select: { packageName: true } } } },
      },
    }),
    db.review.aggregate({ where, _avg: { rating: true }, _count: true }),
  ]);
  const reviews: PublicReview[] = rows.map(({ order, ...r }) => ({ ...r, packageName: order.items[0]?.packageName ?? null }));
  return { reviews, count: agg._count, average: agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : null };
}

/** Staff: hide a review from the store (or show it again). Recorded in the audit log. */
export async function setReviewHidden(args: { reviewId: string; hidden: boolean; actorId: string }) {
  const review = await db.review.findUniqueOrThrow({ where: { id: args.reviewId }, include: { order: { select: { orderNumber: true } } } });
  if (review.isHidden === args.hidden) return;
  await db.$transaction(async (tx) => {
    await tx.review.update({ where: { id: review.id }, data: { isHidden: args.hidden } });
    await audit(
      {
        actorId: args.actorId,
        action: args.hidden ? "review.hide" : "review.show",
        entityType: "Review",
        entityId: review.id,
        summary: `${args.hidden ? "Hid" : "Showed again"} the ${review.rating}★ review of ${review.order.orderNumber}`,
      },
      tx,
    );
  });
}
