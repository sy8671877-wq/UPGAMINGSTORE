// A switched-off manual QR must not be usable anywhere, even for orders placed with it earlier.
import "dotenv/config";
import { afterAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { db } = await import("@/server/db");
const { createOrder } = await import("@/server/orders/service");
const { submitPaymentProof } = await import("@/server/payments/service");

const tag = Date.now();
let productId = "";

afterAll(async () => {
  await db.paymentMethod.updateMany({ where: { code: "fonepay_qr" }, data: { isActive: true } });
  await db.order.deleteMany({ where: { items: { some: { productId } } } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.$disconnect();
});

it("refuses QR payment proofs once the QR method is switched off", async () => {
  const category = await db.category.findFirstOrThrow();
  const p = await db.product.create({
    data: { name: `QR Off ${tag}`, slug: `qr-off-${tag}`, categoryId: category.id, status: "ACTIVE", packages: { create: [{ name: "Pack", pricePaisa: 3500, costPaisa: 2000 }] } },
    include: { packages: true },
  });
  productId = p.id;
  const { order } = await createOrder({
    idempotencyKey: crypto.randomUUID(), userId: null, customerName: "QR Test", customerEmail: `qr-${tag}@example.com`, customerPhone: "9800000000",
    paymentMethod: "fonepay_qr", items: [{ packageId: p.packages[0]!.id, quantity: 1, fields: {} }],
  });
  await db.paymentMethod.updateMany({ where: { isManual: true }, data: { isActive: false } });
  const file = new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" });
  await expect(submitPaymentProof({ orderId: order.id, screenshot: file, transactionReference: "REF-1" })).rejects.toThrow(/not available/);
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_PAYMENT");
  // New orders can't choose it either.
  await expect(createOrder({
    idempotencyKey: crypto.randomUUID(), userId: null, customerName: "QR Test", customerEmail: `qr-${tag}@example.com`, customerPhone: "9800000000",
    paymentMethod: "fonepay_qr", items: [{ packageId: p.packages[0]!.id, quantity: 1, fields: {} }],
  })).rejects.toThrow(/available payment method/);
});
