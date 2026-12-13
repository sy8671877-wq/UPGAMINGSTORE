// Integration tests against the real PostgreSQL database in DATABASE_URL (use a dev/test DB only).
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

const { db } = await import("@/server/db");
const { createOrder, OrderError, customerCancelOrder } = await import("@/server/orders/service");
const { quoteCart } = await import("@/server/orders/quote");

let packageId = "";
let productId = "";
const couponCode = `ITEST${Date.now()}`;
const tag = Date.now();

beforeAll(async () => {
  const category = await db.category.findFirstOrThrow();
  const product = await db.product.create({
    data: {
      name: `Integration Product ${tag}`, slug: `itest-${tag}`, categoryId: category.id, status: "ACTIVE",
      packages: { create: { name: "Limited Pack", pricePaisa: 50000, costPaisa: 40000, stock: 3 } },
      inputFields: { create: { key: "player_id", label: "Player ID", type: "NUMBER", isRequired: true } },
    },
    include: { packages: true },
  });
  productId = product.id;
  packageId = product.packages[0]!.id;
  await db.coupon.create({ data: { code: couponCode, type: "FIXED", value: 10000, usageLimit: 1 } });
});

afterAll(async () => {
  // Keep test data out of the storefront (orders are kept for referential integrity).
  if (productId) await db.product.update({ where: { id: productId }, data: { status: "DISABLED" } });
  await db.coupon.updateMany({ where: { code: couponCode }, data: { isActive: false } });
  await db.$disconnect();
});

const input = (key: string, email = `itest-${tag}@example.com`, couponCode?: string) => ({
  idempotencyKey: key, userId: null, customerName: "Integration", customerEmail: email, customerPhone: "9800000000",
  paymentMethod: "fonepay_qr", couponCode, items: [{ packageId, quantity: 1, fields: { player_id: "123456" } }],
});

describe("order service (real database)", () => {
  it("prices from the database, ignoring anything the browser could send", async () => {
    const q = await quoteCart([{ packageId, quantity: 2, fields: { player_id: "1", unitPricePaisa: "1" } as Record<string, string> }]);
    expect(q.subtotalPaisa).toBe(100000);
    expect(q.lines[0]!.unitPricePaisa).toBe(50000);
  });

  it("rejects invalid game details on the server", async () => {
    await expect(createOrder({ ...input(crypto.randomUUID()), items: [{ packageId, quantity: 1, fields: { player_id: "abc" } }] })).rejects.toBeInstanceOf(OrderError);
  });

  it("never oversells stock under concurrent checkouts", async () => {
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => createOrder(input(crypto.randomUUID()))));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(3);
    const pkg = await db.productPackage.findUniqueOrThrow({ where: { id: packageId } });
    expect(pkg.stock).toBe(0);
    const orders = await db.order.count({ where: { items: { some: { packageId } } } });
    expect(orders).toBe(3);
  });

  it("releases stock when an unpaid order is cancelled", async () => {
    const order = await db.order.findFirstOrThrow({ where: { items: { some: { packageId } }, status: "PENDING_PAYMENT" } });
    await customerCancelOrder(order.id);
    const pkg = await db.productPackage.findUniqueOrThrow({ where: { id: packageId } });
    expect(pkg.stock).toBe(1);
  });

  it("is idempotent: the same key returns the same order", async () => {
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([createOrder(input(key)), createOrder(input(key))]);
    expect(a.order.id).toBe(b.order.id);
    expect(await db.order.count({ where: { idempotencyKey: key } })).toBe(1);
    // cancel to restore stock for the coupon test
    await customerCancelOrder(a.order.id);
  });

  it("enforces coupon usage limits atomically and frees the use on cancel", async () => {
    await db.productPackage.update({ where: { id: packageId }, data: { stock: 10 } });
    const results = await Promise.allSettled([
      createOrder(input(crypto.randomUUID(), `c1-${tag}@example.com`, couponCode)),
      createOrder(input(crypto.randomUUID(), `c2-${tag}@example.com`, couponCode)),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof createOrder>>>[];
    expect(ok).toHaveLength(1);
    expect(ok[0]!.value.order.totalPaisa).toBe(40000);
    expect((await db.coupon.findUniqueOrThrow({ where: { code: couponCode } })).usedCount).toBe(1);
    await customerCancelOrder(ok[0]!.value.order.id);
    expect((await db.coupon.findUniqueOrThrow({ where: { code: couponCode } })).usedCount).toBe(0);
  });

  it("cannot skip payment verification via cancellation of non-pending orders", async () => {
    const { order } = await createOrder(input(crypto.randomUUID()));
    await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
    await expect(customerCancelOrder(order.id)).rejects.toBeInstanceOf(OrderError);
  });
});
