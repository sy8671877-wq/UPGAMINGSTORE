// Customer reviews: only the order's own customer, only after delivery, one per order; staff can hide.
// Runs against DATABASE_URL (development database only).
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
let currentUser: { id: string } | null = null;
vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => currentUser && { ...currentUser, email: "x", name: "x", phone: null, role: "customer", permissions: [], isReseller: false } }));

const { db } = await import("@/server/db");
const { submitReview, getProductReviews, setReviewHidden, reviewDisplayName, ReviewError } = await import("@/server/reviews/service");
const { submitReviewAction } = await import("@/app/actions/reviews");

const tag = `REV${Date.now()}`;
let productId = "";
let packageId = "";
const userIds: string[] = [];
let n = 0;

async function makeUser(name: string) {
  const role = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
  const u = await db.user.create({ data: { email: `${tag.toLowerCase()}-${++n}@example.com`, name, passwordHash: "x", roleId: role.id } });
  userIds.push(u.id);
  return u;
}

async function makeOrder(userId: string | null, status: "COMPLETED" | "PAID" = "COMPLETED", customerName = "Sita Sharma") {
  return db.order.create({
    data: {
      orderNumber: `${tag}-${++n}`, idempotencyKey: crypto.randomUUID(), userId, customerName, customerEmail: "rev@example.com", customerPhone: "9800000000",
      paymentMethod: "fonepay_qr", status, subtotalPaisa: 10000, totalPaisa: 10000,
      items: { create: { productId, packageId, productName: `${tag} Game`, packageName: "100 Diamonds", unitPricePaisa: 10000, unitCostPaisa: 8000, quantity: 1, lineTotalPaisa: 10000, fieldValues: {} } },
    },
  });
}

beforeAll(async () => {
  const category = await db.category.findFirstOrThrow({ where: { isActive: true } });
  const p = await db.product.create({
    data: { name: `${tag} Game`, slug: tag.toLowerCase(), categoryId: category.id, status: "ACTIVE", packages: { create: [{ name: "100 Diamonds", pricePaisa: 10000 }] } },
    include: { packages: true },
  });
  productId = p.id;
  packageId = p.packages[0]!.id;
});

afterAll(async () => {
  await db.order.deleteMany({ where: { orderNumber: { startsWith: tag } } });
  if (productId) await db.product.delete({ where: { id: productId } });
  await db.adminActivityLog.deleteMany({ where: { entityType: "Review", summary: { contains: tag } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
});

describe("reviews", () => {
  it("shows only a short name", () => {
    expect(reviewDisplayName("Sita Sharma")).toBe("Sita S.");
    expect(reviewDisplayName("Ram")).toBe("Ram");
    expect(reviewDisplayName("Anonymous Participant")).toBe("Anonymous P.");
    expect(reviewDisplayName("  <> ")).toBe("Customer");
  });

  it("one review per delivered order; not before delivery; 1–5 stars", async () => {
    const u = await makeUser("Sita Sharma");
    const done = await makeOrder(u.id);
    const notYet = await makeOrder(u.id, "PAID");

    await expect(submitReview({ orderId: notYet.id, rating: 5 })).rejects.toBeInstanceOf(ReviewError);
    await expect(submitReview({ orderId: done.id, rating: 0 })).rejects.toThrow("1 to 5");
    await expect(submitReview({ orderId: done.id, rating: 6 })).rejects.toThrow("1 to 5");

    const r = await submitReview({ orderId: done.id, rating: 4, comment: "  Fast delivery!\u0007  " });
    expect(r).toMatchObject({ rating: 4, comment: "Fast delivery!", displayName: "Sita S.", productId, userId: u.id });
    await expect(submitReview({ orderId: done.id, rating: 5 })).rejects.toThrow("already reviewed");
  });

  it("only the customer who placed the order can review it through the website", async () => {
    const owner = await makeUser("Hari Bahadur");
    const other = await makeUser("Someone Else");
    const order = await makeOrder(owner.id, "COMPLETED", "Hari Bahadur");
    const fd = (rating: string) => {
      const f = new FormData();
      f.set("orderNumber", order.orderNumber);
      f.set("rating", rating);
      f.set("comment", "Great");
      return f;
    };

    currentUser = null;
    expect((await submitReviewAction({}, fd("5"))).ok).toBe(false);
    currentUser = { id: other.id };
    expect((await submitReviewAction({}, fd("5"))).message).toMatch(/Only the customer/);
    currentUser = { id: owner.id };
    expect((await submitReviewAction({}, fd("9"))).ok).toBe(false);
    expect(await submitReviewAction({}, fd("5"))).toEqual({ ok: true, message: "Thank you for your review!" });
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(1);
    currentUser = null;
  });

  it("averages visible reviews; staff can hide one (audited)", async () => {
    const before = await getProductReviews(productId);
    expect(before.count).toBe(2); // 4 and 5 from the tests above
    expect(before.average).toBe(4.5);
    expect(before.reviews[0]).toMatchObject({ packageName: "100 Diamonds" });

    const admin = await makeUser("Admin Person");
    const low = await submitReview({ orderId: (await makeOrder(null)).id, rating: 1, comment: `${tag} spam` });
    expect((await getProductReviews(productId)).count).toBe(3);
    await setReviewHidden({ reviewId: low.id, hidden: true, actorId: admin.id });
    const after = await getProductReviews(productId);
    expect(after.count).toBe(2);
    expect(after.reviews.map((r) => r.id)).not.toContain(low.id);
    expect(await db.adminActivityLog.count({ where: { action: "review.hide", entityId: low.id, actorId: admin.id } })).toBe(1);
  });
});
