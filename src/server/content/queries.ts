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
  return { banners, promotions, testimonials, faqs };
}

export async function getFaqs() {
  return db.faq.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
}
