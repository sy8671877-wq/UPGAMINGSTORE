// Integration tests for reseller prices against the real database in DATABASE_URL
// (development database only). Everything created here is removed afterwards.
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }), cookies: async () => ({ get: () => undefined }) }));

const { db } = await import("@/server/db");
const { createOrder } = await import("@/server/orders/service");
const { quoteCart } = await import("@/server/orders/quote");

const tag = Date.now();
const ids = { product: "", pkg: "", plain: "", users: [] as string[], coupon: "" };

async function customer(name: string, reseller: boolean) {
  const role = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
  const u = await db.user.create({ data: { email: `reseller-${name}-${tag}@example.com`, name: `Reseller ${name}`, phone: "9800000000", passwordHash: "x", roleId: role.id, isReseller: reseller, resellerSince: reseller ? new Date() : null } });
  ids.users.push(u.id);
  return u;
}

function order(userId: string | null, extra: Record<string, unknown> = {}, items = [{ packageId: ids.pkg, quantity: 2, fields: {} }]) {
  return createOrder({
    idempotencyKey: crypto.randomUUID(), userId, customerName: "Buyer", customerEmail: `reseller-buyer-${tag}@example.com`, customerPhone: "9800000000",
    paymentMethod: "fonepay_qr", items, ...extra,
  });
}

beforeAll(async () => {
  const category = await db.category.findFirstOrThrow();
  const p = await db.product.create({
    data: {
      name: `Reseller Product ${tag}`, slug: `reseller-product-${tag}`, categoryId: category.id, status: "ACTIVE",
      packages: { create: [{ name: "Cheap", pricePaisa: 10000, resellerPricePaisa: 9000, costPaisa: 8500, sortOrder: 0 }, { name: "Plain", pricePaisa: 5000, costPaisa: 4000, sortOrder: 1 }] },
    },
    include: { packages: { orderBy: { sortOrder: "asc" } } },
  });
  ids.product = p.id;
  ids.pkg = p.packages[0]!.id;
  ids.plain = p.packages[1]!.id;
  const c = await db.coupon.create({ data: { code: `RESELL${tag}`, type: "PERCENT", value: 10 } });
  ids.coupon = c.id;
});

afterAll(async () => {
  await db.order.deleteMany({ where: { OR: [{ userId: { in: ids.users } }, { items: { some: { productId: ids.product } } }] } });
  await db.coupon.deleteMany({ where: { id: ids.coupon } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.product.deleteMany({ where: { id: ids.product } });
  await db.$disconnect();
});

describe("reseller prices (real database)", () => {
  it("charges an approved reseller the reseller price, worked out on the server", async () => {
    const r = await customer("ok", true);
    const { order: o } = await order(r.id);
    expect(o.totalPaisa).toBe(18000);
    expect(o.resellerPricing).toBe(true);
    const items = await db.orderItem.findMany({ where: { orderId: o.id } });
    expect(items[0]!.unitPricePaisa).toBe(9000);
  });

  it("uses the normal price for a package with no reseller price", async () => {
    const r = await customer("plain", true);
    const { order: o } = await order(r.id, {}, [{ packageId: ids.plain, quantity: 1, fields: {} }]);
    expect(o.totalPaisa).toBe(5000);
    expect(o.resellerPricing).toBe(false);
  });

  it("charges normal customers, guests and disabled resellers the normal price", async () => {
    const normal = await customer("normal", false);
    expect((await order(normal.id)).order.totalPaisa).toBe(20000);
    expect((await order(null)).order.totalPaisa).toBe(20000);
    const off = await customer("off", true);
    await db.user.update({ where: { id: off.id }, data: { isActive: false } });
    const { order: o } = await order(off.id);
    expect(o.totalPaisa).toBe(20000);
    expect(o.resellerPricing).toBe(false);
  });

  it("ignores a price or reseller flag sent by the browser", async () => {
    const normal = await customer("forge", false);
    const { order: o } = await order(normal.id, { reseller: true, totalPaisa: 1, items: [{ packageId: ids.pkg, quantity: 2, fields: {}, unitPricePaisa: 1 }] });
    expect(o.totalPaisa).toBe(20000);
  });

  it("refuses coupons on reseller prices but still lets normal customers use them", async () => {
    const r = await customer("coupon", true);
    await expect(order(r.id, { couponCode: `RESELL${tag}` })).rejects.toThrow(/reseller/i);
    const normal = await customer("coupon-normal", false);
    expect((await order(normal.id, { couponCode: `RESELL${tag}` })).order.totalPaisa).toBe(18000);
  });

  it("quotes reseller prices only when asked by the server", async () => {
    const lines = [{ packageId: ids.pkg, quantity: 1, fields: {} }];
    expect((await quoteCart(lines)).totalPaisa).toBe(10000);
    const q = await quoteCart(lines, { reseller: true });
    expect(q.totalPaisa).toBe(9000);
    expect(q.lines[0]!.isResellerPrice).toBe(true);
  });

  it("the database refuses a zero or negative reseller price", async () => {
    await expect(db.productPackage.update({ where: { id: ids.plain }, data: { resellerPricePaisa: 0 } })).rejects.toThrow();
  });
});
