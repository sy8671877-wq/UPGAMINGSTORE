// A homepage promotion that shows a coupon code disappears once the coupon stops working.
// Runs against DATABASE_URL (development database only).
import "dotenv/config";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { db } = await import("@/server/db");
const { getHomeContent } = await import("@/server/content/queries");

const TAG = `PROMO${Date.now()}`;
const promoIds: string[] = [];
const couponCodes: string[] = [];

async function promo(title: string, couponCode: string | null) {
  const p = await db.promotion.create({ data: { title: `${TAG} ${title}`, couponCode } });
  promoIds.push(p.id);
}
async function coupon(code: string, data: Partial<{ isActive: boolean; endsAt: Date; usageLimit: number; usedCount: number }> = {}) {
  await db.coupon.create({ data: { code, type: "PERCENT", value: 5, ...data } });
  couponCodes.push(code);
}

afterAll(async () => {
  await db.promotion.deleteMany({ where: { id: { in: promoIds } } });
  await db.coupon.deleteMany({ where: { code: { in: couponCodes } } });
});

describe("homepage promotions", () => {
  it("shows a coupon card only while the coupon can be used", async () => {
    await coupon(`${TAG}OK`);
    await coupon(`${TAG}OFF`, { isActive: false });
    await coupon(`${TAG}OLD`, { endsAt: new Date(Date.now() - 86_400_000) });
    await coupon(`${TAG}FULL`, { usageLimit: 1, usedCount: 1 });
    await promo("no coupon", null);
    await promo("working", `${TAG.toLowerCase()}ok`);
    await promo("deleted", `${TAG}GONE`);
    await promo("off", `${TAG}OFF`);
    await promo("expired", `${TAG}OLD`);
    await promo("used up", `${TAG}FULL`);

    const titles = (await getHomeContent()).promotions.map((p) => p.title).filter((t) => t.startsWith(TAG));
    expect(titles.sort()).toEqual([`${TAG} no coupon`, `${TAG} working`]);
  });
});
