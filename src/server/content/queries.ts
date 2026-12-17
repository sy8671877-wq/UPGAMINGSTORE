import "server-only";
import { db } from "../db";

export async function getHomeContent() {
  const now = new Date();
  const [banners, promotions, testimonials, faqs] = await Promise.all([
    db.banner.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] }),
    db.promotion.findMany({
      where: {
        isActive: true,
        AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
      },
      orderBy: { sortOrder: "asc" },
    }),
    db.testimonial.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 6 }),
    db.faq.findMany({ where: { isActive: true, showOnHome: true }, orderBy: { sortOrder: "asc" }, take: 6 }),
  ]);
  return { banners, promotions: await withWorkingCoupons(promotions, now), testimonials, faqs };
}

export async function getFaqs() {
  return db.faq.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
}

/**
 * A promotion that advertises a coupon code is shown only while that coupon can really be used:
 * it exists, is switched on, is inside its dates and has uses left. Deleting or switching off a
 * coupon therefore also takes its homepage card down.
 */
async function withWorkingCoupons<P extends { couponCode: string | null }>(promotions: P[], now: Date): Promise<P[]> {
  const codes = [...new Set(promotions.map((p) => p.couponCode?.trim().toUpperCase()).filter((c): c is string => !!c))];
  if (codes.length === 0) return promotions;
  const coupons = await db.coupon.findMany({
    where: {
      code: { in: codes },
      isActive: true,
      AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
    },
    select: { code: true, usageLimit: true, usedCount: true },
  });
  const working = new Set(coupons.filter((c) => c.usageLimit === null || c.usedCount < c.usageLimit).map((c) => c.code));
  return promotions.filter((p) => !p.couponCode?.trim() || working.has(p.couponCode.trim().toUpperCase()));
}
