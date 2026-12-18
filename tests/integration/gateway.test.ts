// Integration tests for automatic online payments (APINepal) against the real database in
// DATABASE_URL (development database only). APINepal's HTTP API is replaced by an in-memory fake.
import "dotenv/config";
import { createHmac } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

process.env.APINEPAL_SECRET_KEY = "sk_test_integration";
process.env.APINEPAL_WEBHOOK_SECRET = "whsec_integration";
process.env.APINEPAL_BASE_URL = "https://apinepal.test";

// ── Fake APINepal ────────────────────────────────────────────────────────────
type Remote = { id: string; status: "pending" | "succeeded" | "failed"; identifier: string; amount_paisa: number; currency: string; qr?: boolean };
const QR_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
const remote = new Map<string, Remote>();
const idem = new Map<string, string>();
let creates = 0;
let seq = 0;
const realFetch = globalThis.fetch;
let lastCreateBody: Record<string, unknown> = {};
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== "https://apinepal.test") return realFetch(input, init);
  const auth = new Headers(init?.headers).get("authorization");
  if (auth !== "Bearer sk_test_integration") return Response.json({ success: false, code: "invalid_key", message: "bad key" }, { status: 401 });
  const view = (p: Remote) => ({
    ...p, amount: p.amount_paisa / 100, checkout_url: `https://apinepal.test/checkout/cs_${p.id}`, paid_at: p.status === "succeeded" ? new Date().toISOString() : null,
    ...(p.qr ? {
      qr_string: "", qr_png_base64: QR_PNG,
      bank_apps: { apps: [
        { id: "nabil", name: "Nabil", app_name: "nBank by Nabil", logo_url: "https://apinepal.com/brand-logos/apps/nabil.webp", open_url: "https://apinepal.com/api/pay/open/abc" },
        { id: "evil", name: "Evil", app_name: "Evil Bank", open_url: "https://evil.example/steal" },
      ] },
    } : {}),
  });
  if (init?.method === "POST" && (url.pathname === "/v2/payments" || url.pathname === "/v2/qr/fonepay")) {
    const key = new Headers(init.headers).get("idempotency-key") ?? "";
    const body = JSON.parse(String(init.body));
    lastCreateBody = body;
    let id = idem.get(key);
    if (!id) {
      creates++;
      id = `PAY${Date.now().toString(36).toUpperCase()}${String(++seq).padStart(4, "0")}`;
      idem.set(key, id);
      remote.set(id, { id, status: "pending", identifier: body.identifier, amount_paisa: Math.round(body.amount * 100), currency: "NPR", qr: url.pathname === "/v2/qr/fonepay" });
    }
    return Response.json({ success: true, data: view(remote.get(id)!) });
  }
  const m = url.pathname.match(/^\/v2\/payments\/([A-Za-z0-9]+)$/);
  if (m && (init?.method ?? "GET") === "GET") {
    const p = remote.get(m[1]!);
    return p ? Response.json({ success: true, data: view(p) }) : Response.json({ success: false, code: "not_found", message: "nope" }, { status: 404 });
  }
  return Response.json({ success: false, code: "unexpected" }, { status: 500 });
});

const { db } = await import("@/server/db");
const { createOrder, OrderError, customerCancelOrder } = await import("@/server/orders/service");
const gw = await import("@/server/payments/gateway");
const { submitPaymentProof } = await import("@/server/payments/service");

const tag = Date.now();
let packageId = "";
let productId = "";
let methodWasActive = false;

async function newOrder(fields = { player_id: "123456" }) {
  const { order } = await createOrder({
    idempotencyKey: crypto.randomUUID(), userId: null, customerName: "Gateway Test", customerEmail: `gw-${tag}@example.com`,
    customerPhone: "9800000000", paymentMethod: "apinepal", items: [{ packageId, quantity: 1, fields }],
  });
  return order;
}

function signedWebhook(body: object) {
  const raw = JSON.stringify(body);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", "whsec_integration").update(`${t}.${raw}`).digest("hex");
  return new Request("https://store.test/api/webhooks/apinepal", { method: "POST", body: raw, headers: { "X-ANP-Signature": `t=${t},v1=${sig}`, "Content-Type": "application/json" } });
}

beforeAll(async () => {
  const method = await db.paymentMethod.findUniqueOrThrow({ where: { code: "apinepal" } });
  methodWasActive = method.isActive;
  await db.paymentMethod.update({ where: { code: "apinepal" }, data: { isActive: true } });
  const category = await db.category.findFirstOrThrow();
  const product = await db.product.create({
    data: {
      name: `Gateway Test ${tag}`, slug: `gwtest-${tag}`, categoryId: category.id, status: "ACTIVE",
      packages: { create: { name: "Gateway Pack", pricePaisa: 48450, costPaisa: 40000 } },
      inputFields: { create: { key: "player_id", label: "Player ID", type: "NUMBER", isRequired: true } },
    },
    include: { packages: true },
  });
  productId = product.id;
  packageId = product.packages[0]!.id;
});

beforeEach(() => { creates = 0; });

afterAll(async () => {
  await db.paymentMethod.update({ where: { code: "apinepal" }, data: { isActive: methodWasActive } });
  if (productId) {
    // Remove the test orders (and their pending online payments) so the background check never polls them.
    await db.order.deleteMany({ where: { items: { some: { productId } } } });
    await db.product.delete({ where: { id: productId } }).catch(() => db.product.update({ where: { id: productId }, data: { status: "DISABLED" } }));
  }
  await db.$disconnect();
});

describe("APINepal online payments (real database, fake gateway)", () => {
  it("starts a payment for the exact order total and reuses it on repeated clicks", async () => {
    const order = await newOrder();
    const a = await gw.startGatewayPayment(order.id);
    const b = await gw.startGatewayPayment(order.id);
    expect(a.checkoutUrl).toBe(b.checkoutUrl);
    expect(creates).toBe(1);
    const rows = await db.gatewayPayment.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.amountPaisa).toBe(48450);
    expect(rows[0]!.mode).toBe("test");
  });

  it("returns the payable QR and only APINepal bank-app links for the popup, and serves the same QR again", async () => {
    const order = await newOrder();
    const a = await gw.startGatewayPayment(order.id, { qr: true });
    expect(a.qrPng).toBe(QR_PNG);
    expect(a.bankApps.map((x) => x.name)).toEqual(["nBank by Nabil"]); // the off-site link is dropped
    const b = await gw.startGatewayPayment(order.id, { qr: true });
    expect(b.qrPng).toBe(QR_PNG);
    expect(creates).toBe(1);
    const row = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(JSON.stringify(row.raw)).not.toContain("base64"); // the image is not stored
  });

  it("sends return URLs only when the store has a public address (APINepal rejects localhost)", async () => {
    const saved = process.env.APP_URL;
    try {
      process.env.APP_URL = "http://localhost:3000";
      await gw.startGatewayPayment((await newOrder()).id);
      expect(lastCreateBody).not.toHaveProperty("success_url");
      expect(lastCreateBody).not.toHaveProperty("cancel_url");
      expect(lastCreateBody).not.toHaveProperty("ipn_url");

      process.env.APP_URL = "https://shop.example.com";
      const order = await newOrder();
      await gw.startGatewayPayment(order.id);
      expect(lastCreateBody.success_url).toBe(`https://shop.example.com/orders/${order.orderNumber}/payment-return`);
      expect(lastCreateBody.cancel_url).toBe(`https://shop.example.com/orders/${order.orderNumber}`);
      expect(lastCreateBody.ipn_url).toBe("https://shop.example.com/api/webhooks/apinepal");
    } finally {
      if (saved === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = saved;
    }
  });

  it("the background check confirms a payment even if the customer never comes back", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    await gw.syncRecentGatewayPayments(50);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_PAYMENT");
    remote.get(gp.providerPaymentId)!.status = "succeeded";
    await db.gatewayPayment.update({ where: { id: gp.id }, data: { lastCheckedAt: new Date(Date.now() - 60_000) } });
    await gw.syncRecentGatewayPayments(50);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
  });

  it("refuses a gateway payment id that already belongs to another order", async () => {
    const first = await newOrder();
    await gw.startGatewayPayment(first.id);
    const taken = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: first.id } });
    const second = await newOrder();
    // Make the fake gateway answer the next create with the id already stored for `first`.
    idem.set(`${second.id}-1`, taken.providerPaymentId);
    await expect(gw.startGatewayPayment(second.id)).rejects.toBeInstanceOf(OrderError);
    expect(await db.gatewayPayment.count({ where: { orderId: second.id } })).toBe(0);
  });

  it("does nothing while the payment is pending", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    expect(await gw.syncOrderGatewayPayments(order.id)).toBe("pending");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_PAYMENT");
  });

  it("marks the order paid once APINepal confirms, exactly once even with concurrent checks", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    remote.get(gp.providerPaymentId)!.status = "succeeded";

    const results = await Promise.all([gw.syncGatewayPayment(gp.id), gw.syncGatewayPayment(gp.id), gw.syncOrderGatewayPayments(order.id)]);
    expect(results.filter((r) => r === "paid")).toHaveLength(1);

    const after = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true, statusHistory: true } });
    expect(after.status).toBe("PAID");
    expect(after.paymentVerifiedAt).not.toBeNull();
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ status: "APPROVED", provider: "apinepal", amountPaisa: 48450, transactionReference: gp.providerPaymentId });
    // Rows written in the same transaction can share a timestamp, so compare without relying on row order.
    expect(after.statusHistory.map((h) => h.toStatus).sort()).toEqual(["PAID", "PENDING_PAYMENT", "PENDING_VERIFICATION"]);
    expect(await gw.syncGatewayPayment(gp.id)).toBe("already_processed");
  });

  it("never applies a payment whose amount differs from the order", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    Object.assign(remote.get(gp.providerPaymentId)!, { status: "succeeded", amount_paisa: 100 });

    expect(await gw.syncGatewayPayment(gp.id)).toBe("needs_review");
    const after = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true, notes: true } });
    expect(after.status).toBe("PENDING_PAYMENT");
    expect(after.paymentVerifiedAt).toBeNull();
    expect(after.payments).toHaveLength(0);
    expect(after.notes.some((n) => n.visibility === "INTERNAL" && n.body.includes("not applied automatically"))).toBe(true);
    expect((await db.gatewayPayment.findUniqueOrThrow({ where: { id: gp.id } })).needsReview).toBe(true);
  });

  it("flags (does not revive) a payment that arrives after the order was cancelled", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    await customerCancelOrder(order.id);
    remote.get(gp.providerPaymentId)!.status = "succeeded";
    expect(await gw.syncGatewayPayment(gp.id)).toBe("needs_review");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CANCELLED");

    const admin = await db.user.findFirstOrThrow({ where: { role: { name: "super_admin" } } });
    await gw.resolveGatewayReview({ gatewayPaymentId: gp.id, actorId: admin.id, note: "Refunded in APINepal" });
    expect((await db.gatewayPayment.findUniqueOrThrow({ where: { id: gp.id } })).reviewedAt).not.toBeNull();
  });

  it("marks failed/expired payments as failed and keeps the order open", async () => {
    const order = await newOrder();
    await gw.startGatewayPayment(order.id);
    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
    remote.get(gp.providerPaymentId)!.status = "failed";
    expect(await gw.syncGatewayPayment(gp.id)).toBe("failed");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_PAYMENT");
    // A new attempt creates a new gateway payment.
    await gw.startGatewayPayment(order.id);
    expect(await db.gatewayPayment.count({ where: { orderId: order.id } })).toBe(2);
  });

  describe("webhook", () => {
    it("rejects an invalid signature", async () => {
      const req = new Request("https://store.test/api/webhooks/apinepal", { method: "POST", body: "{}", headers: { "X-ANP-Signature": "t=1,v1=00" } });
      expect((await gw.handleApiNepalWebhook(req)).status).toBe(400);
    });

    it("does not trust the webhook body: a 'succeeded' event for a still-pending payment changes nothing", async () => {
      const order = await newOrder();
      await gw.startGatewayPayment(order.id);
      const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
      const res = await gw.handleApiNepalWebhook(signedWebhook({ event: "payment.succeeded", data: { id: gp.providerPaymentId, amount_paisa: 48450, status: "succeeded" } }));
      expect(res.status).toBe(200);
      expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_PAYMENT");
    });

    it("confirms the order when APINepal's API agrees, and ignores the duplicate retry", async () => {
      const order = await newOrder();
      await gw.startGatewayPayment(order.id);
      const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: order.id } });
      remote.get(gp.providerPaymentId)!.status = "succeeded";
      const event = { event: "payment.succeeded", data: { id: gp.providerPaymentId, identifier: gp.identifier, amount_paisa: 48450, status: "succeeded" } };
      expect((await gw.handleApiNepalWebhook(signedWebhook(event))).status).toBe(200);
      expect((await gw.handleApiNepalWebhook(signedWebhook(event))).status).toBe(200);
      const after = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true } });
      expect(after.status).toBe("PAID");
      expect(after.payments).toHaveLength(1);
    });

    it("acknowledges unknown payment ids without side effects", async () => {
      expect((await gw.handleApiNepalWebhook(signedWebhook({ event: "payment.succeeded", data: { id: "NOTOURS123" } }))).status).toBe(200);
    });
  });

  it("still accepts a manual QR screenshot as a fallback for an online-payment order", async () => {
    const order = await newOrder();
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#7c3aed" } }).png().toBuffer();
    const file = new File([new Uint8Array(png)], "proof.png", { type: "image/png" });
    const record = await submitPaymentProof({ orderId: order.id, screenshot: file, transactionReference: `FALLBACK-${tag}` });
    expect(record.methodCode).toBe("fonepay_qr");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING_VERIFICATION");
  });

  it("refuses online payment at checkout when the server has no keys", async () => {
    const saved = process.env.APINEPAL_SECRET_KEY;
    delete process.env.APINEPAL_SECRET_KEY;
    try {
      await expect(newOrder()).rejects.toBeInstanceOf(OrderError);
    } finally {
      process.env.APINEPAL_SECRET_KEY = saved;
    }
  });
});

const { cancelStalePendingOrders } = await import("@/server/orders/auto-cancel");

describe("automatic cancel of orders unpaid for 48 hours", () => {
  const ago = (h: number) => new Date(Date.now() - h * 3600_000);
  async function age(orderId: string, hours: number) {
    await db.order.update({ where: { id: orderId }, data: { createdAt: ago(hours) } });
    await db.orderStatusHistory.updateMany({ where: { orderId }, data: { createdAt: ago(hours) } });
    await db.gatewayPayment.updateMany({ where: { orderId }, data: { createdAt: ago(hours) } });
  }
  const status = async (id: string) => (await db.order.findUniqueOrThrow({ where: { id } })).status;

  it("cancels only unpaid orders past 48 h, returns stock, and never touches a submitted screenshot", async () => {
    await db.productPackage.update({ where: { id: packageId }, data: { stock: 10 } });
    const old = await newOrder();
    const fresh = await newOrder();
    const proof = await newOrder();
    expect((await db.productPackage.findUniqueOrThrow({ where: { id: packageId } })).stock).toBe(7);

    await age(old.id, 49);
    await age(fresh.id, 47);
    await age(proof.id, 49);
    // A payment row waiting for staff blocks auto-cancel even if the order status says Pending Payment.
    await db.paymentRecord.create({ data: { orderId: proof.id, methodCode: "apinepal", provider: "manual_qr", amountPaisa: proof.totalPaisa, transactionReference: `T${tag}`, status: "SUBMITTED" } });

    const r = await cancelStalePendingOrders({ orderIds: [old.id, fresh.id, proof.id] });
    expect(r.cancelled).toEqual([old.orderNumber]);
    expect(await status(old.id)).toBe("CANCELLED");
    expect(await status(fresh.id)).toBe("PENDING_PAYMENT");
    expect(await status(proof.id)).toBe("PENDING_PAYMENT");
    expect((await db.productPackage.findUniqueOrThrow({ where: { id: packageId } })).stock).toBe(8);

    const hist = await db.orderStatusHistory.findFirstOrThrow({ where: { orderId: old.id, toStatus: "CANCELLED" } });
    expect(hist.note).toMatch(/not paid within 48 hours/);
    expect(hist.customerVisible).toBe(true);
    expect(await db.adminActivityLog.count({ where: { action: "order.auto_cancel", entityId: old.id, actorId: null } })).toBe(1);

    // Running again changes nothing.
    expect((await cancelStalePendingOrders({ orderIds: [old.id] })).cancelled).toEqual([]);
    await db.productPackage.update({ where: { id: packageId }, data: { stock: null } });
  });

  it("restarts the clock when an order returns to Pending Payment", async () => {
    const o = await newOrder();
    await age(o.id, 60);
    await db.orderStatusHistory.create({ data: { orderId: o.id, fromStatus: "PENDING_VERIFICATION", toStatus: "PENDING_PAYMENT", note: "Screenshot rejected, resubmit", createdAt: ago(2) } });
    expect((await cancelStalePendingOrders({ orderIds: [o.id] })).cancelled).toEqual([]);
    expect(await status(o.id)).toBe("PENDING_PAYMENT");
  });

  it("re-checks online payments first: a paid one is applied, not cancelled; an abandoned one is cancelled", async () => {
    const paid = await newOrder();
    await gw.startGatewayPayment(paid.id);
    const abandoned = await newOrder();
    await gw.startGatewayPayment(abandoned.id);
    const recent = await newOrder();
    await gw.startGatewayPayment(recent.id);
    await age(paid.id, 49);
    await age(abandoned.id, 49);
    await age(recent.id, 49);
    await db.gatewayPayment.updateMany({ where: { orderId: recent.id }, data: { createdAt: ago(1) } }); // started paying an hour ago

    const gp = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: paid.id } });
    remote.get(gp.providerPaymentId)!.status = "succeeded";

    const r = await cancelStalePendingOrders({ orderIds: [paid.id, abandoned.id, recent.id] });
    expect(r.cancelled).toEqual([abandoned.orderNumber]);
    expect(await status(paid.id)).not.toBe("CANCELLED");
    expect(await status(recent.id)).toBe("PENDING_PAYMENT");
    expect(await status(abandoned.id)).toBe("CANCELLED");

    // A payment that still arrives after the cancel is flagged for staff, never applied to the cancelled order.
    const late = await db.gatewayPayment.findFirstOrThrow({ where: { orderId: abandoned.id } });
    remote.get(late.providerPaymentId)!.status = "succeeded";
    expect(await gw.syncGatewayPayment(late.id)).toBe("needs_review");
    expect(await status(abandoned.id)).toBe("CANCELLED");
  });

  it("skips (tries again later) when the gateway cannot be reached", async () => {
    const o = await newOrder();
    await gw.startGatewayPayment(o.id);
    await age(o.id, 49);
    const saved = process.env.APINEPAL_SECRET_KEY;
    process.env.APINEPAL_SECRET_KEY = "sk_test_wrong";
    try {
      const r = await cancelStalePendingOrders({ orderIds: [o.id] });
      expect(r.skipped).toEqual([o.orderNumber]);
      expect(await status(o.id)).toBe("PENDING_PAYMENT");
    } finally {
      process.env.APINEPAL_SECRET_KEY = saved;
    }
  });
});
