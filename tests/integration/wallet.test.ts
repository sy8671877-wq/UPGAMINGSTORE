// Integration tests for the store-credit wallet against the real database in DATABASE_URL
// (development database only). Everything created here is removed afterwards.
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }), cookies: async () => ({ get: () => undefined }) }));

const { db } = await import("@/server/db");
const { createOrder, transitionOrder, recordRefund, adminUpdateOrderStatus } = await import("@/server/orders/service");
const { approvePayment, dispatchFulfillment } = await import("@/server/payments/service");
const wallet = await import("@/server/wallet/service");
const { getFinancialSummary } = await import("@/server/reports/service");

const tag = Date.now();
const ids = { product: "", pkg: "", users: [] as string[], adminId: "" };

async function customer(name: string) {
  const role = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
  const u = await db.user.create({ data: { email: `wallet-${name}-${tag}@example.com`, name: `Wallet ${name}`, phone: "9800000000", passwordHash: "x", roleId: role.id } });
  ids.users.push(u.id);
  return u;
}
const balance = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId } })).walletBalancePaisa;
const ledgerSum = async (userId: string) => (await db.walletTransaction.aggregate({ where: { userId }, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0;
const statusOf = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status;

/** Customer adds money: top-up order → proof submitted → staff approve. */
async function topUp(userId: string, npr: number) {
  const order = await wallet.createWalletTopup({ userId, amountPaisa: npr * 100, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
  const payment = await db.$transaction(async (tx) => {
    const p = await tx.paymentRecord.create({ data: { orderId: order.id, methodCode: order.paymentMethod, amountPaisa: order.totalPaisa, transactionReference: `W-${crypto.randomUUID()}`, status: "SUBMITTED" } });
    await transitionOrder(tx, { orderId: order.id, from: "PENDING_PAYMENT", to: "PENDING_VERIFICATION", actorId: null });
    return p;
  });
  await approvePayment({ paymentId: payment.id, actorId: ids.adminId });
  return order;
}

async function purchase(userId: string | null, npr = 35) {
  await db.productPackage.update({ where: { id: ids.pkg }, data: { pricePaisa: npr * 100 } });
  const { order } = await createOrder({
    idempotencyKey: crypto.randomUUID(), userId, customerName: "Wallet Buyer", customerEmail: `wallet-buyer-${tag}@example.com`, customerPhone: "9800000000",
    paymentMethod: "fonepay_qr", items: [{ packageId: ids.pkg, quantity: 1, fields: {} }],
  });
  return order;
}

beforeAll(async () => {
  await db.paymentMethod.update({ where: { code: "wallet" }, data: { isActive: true } });
  const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } });
  ids.adminId = admin.id;
  const category = await db.category.findFirstOrThrow();
  const p = await db.product.create({
    data: { name: `Wallet Product ${tag}`, slug: `wallet-product-${tag}`, categoryId: category.id, status: "ACTIVE", packages: { create: [{ name: "Pack", pricePaisa: 3500, costPaisa: 2000 }] } },
    include: { packages: true },
  });
  ids.product = p.id;
  ids.pkg = p.packages[0]!.id;
});

afterAll(async () => {
  await db.walletTransaction.deleteMany({ where: { userId: { in: ids.users } } });
  await db.refund.deleteMany({ where: { order: { OR: [{ userId: { in: ids.users } }, { items: { some: { productId: ids.product } } }] } } });
  await db.order.deleteMany({ where: { OR: [{ userId: { in: ids.users } }, { items: { some: { productId: ids.product } } }] } });
  await db.adminActivityLog.deleteMany({ where: { entityId: { in: ids.users } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.product.deleteMany({ where: { id: ids.product } });
  await db.$disconnect();
});

describe("wallet (real database)", () => {
  it("adds money only once the top-up is paid, exactly once, and completes the top-up", async () => {
    const u = await customer("topup");
    const order = await wallet.createWalletTopup({ userId: u.id, amountPaisa: 50000, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
    expect(order.kind).toBe("WALLET_TOPUP");
    await dispatchFulfillment(order.id); // unpaid: nothing happens
    expect(await balance(u.id)).toBe(0);

    const paid = await topUp(u.id, 500);
    expect(await balance(u.id)).toBe(50000);
    expect(await statusOf(paid.id)).toBe("COMPLETED");
    // Repeats (webhook + background check + manual retry) never credit twice.
    await dispatchFulfillment(paid.id);
    await wallet.creditPaidTopups();
    await Promise.all([wallet.creditWalletTopup(paid.id), wallet.creditWalletTopup(paid.id)]);
    expect(await balance(u.id)).toBe(50000);
    expect(await db.walletTransaction.count({ where: { userId: u.id } })).toBe(1);
  });

  it("credits a paid top-up that was left uncredited (e.g. the server stopped) in the background", async () => {
    const u = await customer("bg");
    const order = await wallet.createWalletTopup({ userId: u.id, amountPaisa: 20000, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
    await db.$transaction(async (tx) => {
      await transitionOrder(tx, { orderId: order.id, from: "PENDING_PAYMENT", to: "PENDING_VERIFICATION", actorId: null });
      await transitionOrder(tx, { orderId: order.id, from: "PENDING_VERIFICATION", to: "PAID", actorId: null, extra: { paymentVerifiedAt: new Date() } });
    });
    expect(await balance(u.id)).toBe(0);
    await wallet.creditPaidTopups();
    expect(await balance(u.id)).toBe(20000);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("pays an order from the wallet instantly, once", async () => {
    const u = await customer("pay");
    await topUp(u.id, 100);
    const order = await purchase(u.id, 35);
    await wallet.payOrderFromWallet({ orderId: order.id, userId: u.id });
    const after = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true } });
    expect(after.status).toBe("PAID");
    expect(after.paymentVerifiedAt).not.toBeNull();
    expect(after.paymentMethod).toBe("wallet");
    expect(after.payments).toEqual([expect.objectContaining({ provider: "wallet", status: "APPROVED", amountPaisa: 3500 })]);
    expect(await balance(u.id)).toBe(6500);
    await expect(wallet.payOrderFromWallet({ orderId: order.id, userId: u.id })).rejects.toThrow();
    expect(await balance(u.id)).toBe(6500);
  });

  it("never spends the same money twice, even with simultaneous payments", async () => {
    const u = await customer("race");
    await topUp(u.id, 50);
    const a = await purchase(u.id, 35);
    const b = await purchase(u.id, 35);
    const results = await Promise.allSettled([
      wallet.payOrderFromWallet({ orderId: a.id, userId: u.id }),
      wallet.payOrderFromWallet({ orderId: b.id, userId: u.id }),
      wallet.payOrderFromWallet({ orderId: a.id, userId: u.id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await balance(u.id)).toBe(1500);
    expect([await statusOf(a.id), await statusOf(b.id)].sort()).toEqual(["PAID", "PENDING_PAYMENT"]);
    expect(await ledgerSum(u.id)).toBe(1500);
  });

  it("refuses: not enough balance, someone else's order, guest orders, top-ups paid from the wallet", async () => {
    const u = await customer("refuse");
    const other = await customer("other");
    await topUp(other.id, 1000);
    const order = await purchase(u.id, 35);
    await expect(wallet.payOrderFromWallet({ orderId: order.id, userId: u.id })).rejects.toThrow(/Not enough wallet balance/);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");
    await expect(wallet.payOrderFromWallet({ orderId: order.id, userId: other.id })).rejects.toThrow(/your own orders/);
    const guest = await purchase(null, 35);
    await expect(wallet.payOrderFromWallet({ orderId: guest.id, userId: other.id })).rejects.toThrow(/your own orders/);
    const t = await wallet.createWalletTopup({ userId: other.id, amountPaisa: 10000, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
    await expect(wallet.payOrderFromWallet({ orderId: t.id, userId: other.id })).rejects.toThrow(/top-up/);
    expect(await balance(other.id)).toBe(100000);
  });

  it("enforces top-up limits and the on/off switch", async () => {
    const u = await customer("limits");
    const mk = (amountPaisa: number) => wallet.createWalletTopup({ userId: u.id, amountPaisa, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
    await expect(mk(500)).rejects.toThrow(/minimum/);
    await expect(mk(1050)).rejects.toThrow(/whole rupee/);
    await expect(mk(6_000_000)).rejects.toThrow(/maximum/);
    await mk(1000); await mk(1000); await mk(1000);
    await expect(mk(1000)).rejects.toThrow(/unpaid top-ups/);
    await db.paymentMethod.update({ where: { code: "wallet" }, data: { isActive: false } });
    try {
      const v = await customer("off");
      await expect(wallet.createWalletTopup({ userId: v.id, amountPaisa: 10000, phone: "9800000000", idempotencyKey: crypto.randomUUID() })).rejects.toThrow(/not available/);
    } finally {
      await db.paymentMethod.update({ where: { code: "wallet" }, data: { isActive: true } });
    }
  });

  it("refunds to the wallet, and a refunded top-up takes the money back out", async () => {
    const u = await customer("refund");
    const topup = await topUp(u.id, 100);
    const order = await purchase(u.id, 40);
    await wallet.payOrderFromWallet({ orderId: order.id, userId: u.id });
    expect(await balance(u.id)).toBe(6000);

    await recordRefund({ orderId: order.id, actorId: ids.adminId, amountPaisa: 4000, method: "wallet", reason: "Wrong ID" });
    expect(await balance(u.id)).toBe(10000);
    expect(await statusOf(order.id)).toBe("REFUNDED");

    // Guest orders have no wallet.
    const guest = await purchase(null, 35);
    await db.$transaction(async (tx) => {
      await transitionOrder(tx, { orderId: guest.id, from: "PENDING_PAYMENT", to: "PENDING_VERIFICATION", actorId: null });
      await transitionOrder(tx, { orderId: guest.id, from: "PENDING_VERIFICATION", to: "PAID", actorId: null, extra: { paymentVerifiedAt: new Date() } });
    });
    await expect(recordRefund({ orderId: guest.id, actorId: ids.adminId, amountPaisa: 3500, method: "wallet", reason: "x" })).rejects.toThrow(/Guest/);
    expect(await db.refund.count({ where: { orderId: guest.id } })).toBe(0);

    // Completed orders (a credited top-up, a delivered purchase) can't be refunded at all.
    expect(await statusOf(topup.id)).toBe("COMPLETED");
    await expect(recordRefund({ orderId: topup.id, actorId: ids.adminId, amountPaisa: 4000, method: "Bank transfer", reason: "Customer asked" })).rejects.toThrow(/Completed orders can't be refunded/);
    const delivered = await purchase(u.id, 35);
    await wallet.payOrderFromWallet({ orderId: delivered.id, userId: u.id });
    await adminUpdateOrderStatus({ orderId: delivered.id, to: "COMPLETED", actorId: ids.adminId });
    await expect(recordRefund({ orderId: delivered.id, actorId: ids.adminId, amountPaisa: 3500, method: "wallet", reason: "x" })).rejects.toThrow(/Completed orders can't be refunded/);
    expect(await db.refund.count({ where: { orderId: { in: [topup.id, delivered.id] } } })).toBe(0);
    expect(await balance(u.id)).toBe(6500);
    expect(await ledgerSum(u.id)).toBe(await balance(u.id));
  });

  it("staff adjustments apply once, can't go below zero, and are audited", async () => {
    const u = await customer("adjust");
    const nonce = crypto.randomUUID();
    await wallet.adjustWallet({ userId: u.id, amountPaisa: 2500, reason: "Compensation", actorId: ids.adminId, nonce });
    await expect(wallet.adjustWallet({ userId: u.id, amountPaisa: 2500, reason: "Compensation", actorId: ids.adminId, nonce })).rejects.toThrow(/already applied/);
    expect(await balance(u.id)).toBe(2500);
    await expect(wallet.adjustWallet({ userId: u.id, amountPaisa: -3000, reason: "Fix", actorId: ids.adminId, nonce: crypto.randomUUID() })).rejects.toThrow(/Not enough/);
    expect(await db.adminActivityLog.count({ where: { entityId: u.id, action: "wallet.adjust" } })).toBe(1);
    // Staff can add large amounts (e.g. a reseller's deposit), up to NPR 1 crore at a time.
    await wallet.adjustWallet({ userId: u.id, amountPaisa: 5_00_000_00, reason: "Reseller deposit", actorId: ids.adminId, nonce: crypto.randomUUID() });
    expect(await balance(u.id)).toBe(5_00_025_00);
    await expect(wallet.adjustWallet({ userId: u.id, amountPaisa: 1_00_00_001_00, reason: "Too much", actorId: ids.adminId, nonce: crypto.randomUUID() })).rejects.toThrow(/at most/);
    expect(await ledgerSum(u.id)).toBe(await balance(u.id));
    // The database itself refuses a negative balance.
    await expect(db.user.update({ where: { id: u.id }, data: { walletBalancePaisa: -1 } })).rejects.toThrow();
  });

  it("staff can't complete a top-up by hand (only a confirmed payment credits it)", async () => {
    const u = await customer("manual");
    const order = await wallet.createWalletTopup({ userId: u.id, amountPaisa: 10000, phone: "9800000000", idempotencyKey: crypto.randomUUID() });
    await expect(adminUpdateOrderStatus({ orderId: order.id, to: "COMPLETED", actorId: ids.adminId })).rejects.toThrow(/top-ups/);
    await adminUpdateOrderStatus({ orderId: order.id, to: "CANCELLED", actorId: ids.adminId });
    expect(await balance(u.id)).toBe(0);
  });

  it("reports: top-ups are not revenue; orders paid from the wallet are", async () => {
    const range = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };
    const before = await getFinancialSummary(range);
    const u = await customer("report");
    await topUp(u.id, 300);
    const mid = await getFinancialSummary(range);
    expect(mid.grossRevenue).toBe(before.grossRevenue);
    expect(mid.wallet.added - before.wallet.added).toBe(30000);
    const order = await purchase(u.id, 35);
    await wallet.payOrderFromWallet({ orderId: order.id, userId: u.id });
    const after = await getFinancialSummary(range);
    expect(after.grossRevenue - before.grossRevenue).toBe(3500);
    expect(after.wallet.spent - before.wallet.spent).toBe(3500);
  });
});
