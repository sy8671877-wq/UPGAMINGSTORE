"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/lib/validation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { isOrderCustomer } from "@/server/orders/access";
import { REVIEW_COMMENT_MAX, ReviewError, submitReview } from "@/server/reviews/service";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

const input = z.object({
  orderNumber: z.string().trim().min(1).max(40),
  rating: z.coerce.number().int().min(1, "Choose from 1 to 5 stars.").max(5, "Choose from 1 to 5 stars."),
  comment: z.string().max(REVIEW_COMMENT_MAX + 50).optional(),
});

/** The customer rates their own completed order. */
export async function submitReviewAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = input.safeParse({ orderNumber: fd.get("orderNumber"), rating: fd.get("rating"), comment: fd.get("comment") ?? undefined });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.path[0] === "rating" ? "Choose from 1 to 5 stars." : "Please check your review and try again." };
  const order = await db.order.findUnique({
    where: { orderNumber: parsed.data.orderNumber.toUpperCase() },
    select: { id: true, userId: true, items: { take: 1, select: { product: { select: { slug: true } } } } },
  });
  const user = await getCurrentUser();
  if (!order || !(await isOrderCustomer(order, user))) return { ok: false, message: "Only the customer who placed this order can review it." };
  try {
    await enforceRateLimit(RATE_LIMITS.review);
    await submitReview({ orderId: order.id, rating: parsed.data.rating, comment: parsed.data.comment });
  } catch (err) {
    if (err instanceof ReviewError || err instanceof RateLimitError) return { ok: false, message: err.message };
    console.error("[review]", err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
  revalidatePath(`/orders/${parsed.data.orderNumber.toUpperCase()}`);
  const slug = order.items[0]?.product.slug;
  if (slug) revalidatePath(`/products/${slug}`);
  return { ok: true, message: "Thank you for your review!" };
}
