// Integration tests for automatic delivery through Karauti against the real database in DATABASE_URL
// (development database only). Karauti's HTTP API is replaced by an in-memory fake that checks every
// request signature exactly as Karauti documents it.
import "dotenv/config";
import { createHash, createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }), cookies: async () => ({ get: () => undefined }) }));

const MERCHANT = "M2608TEST";
const SECRET = "sk_live_karauti_integration";
const WHSEC = "whsec_karauti_integration";
process.env.KARAUTI_MERCHANT_ID = MERCHANT;
process.env.KARAUTI_SECRET_KEY = SECRET;
process.env.KARAUTI_WEBHOOK_SECRET = WHSEC;
process.env.KARAUTI_BASE_URL = "https://karauti.test/api/v1";
delete process.env.BOTUWA_API_KEY;

// ── Fake Karauti ─────────────────────────────────────────────────────────────
type Remote = { order_id: string; trx_id: string; status: number; failure_code: string | null; message: string; sku: string; target: string; nickname: string | null; sn: string | null; fee: number; balance: number; created_at: string };
const remote = new Map<string, Remote>(); // by order_id
const purchases: string[] = []; // every order_id that really created a purchase
const seenNonces = new Set<string>();
let seq = 0;
/**
 * What the next create for a SKU does:
 *  ok        → accepted, status 0
 *  network   → no answer, nothing created
 *  lost      → created, but the answer never arrives (timeout after the purchase)
 *  error500  → created, then a 500 (outcome unknown to the caller)
 *  refuse    → 422 INVALID_SKU, nothing created
 */
const behaviour = new Map<string, "ok" | "network" | "lost" | "error500" | "refuse">();
/** When set, POST /transaction is refused with this code before anything else (e.g. a supplier paused). */
let refuseAllCreates: string | null = null;

const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== "https://karauti.test") return realFetch(input, init);
  const fail = (status: number, failure_code: string, error_msg: string) => Response.json({ status: 0, error_msg, failure_code }, { status });
  if (init?.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "Every endpoint is POST.");

  // Authentication exactly as documented.
  const h = new Headers(init.headers);
  const body = String(init.body ?? "");
  const ts = h.get("x-karauti-timestamp") ?? "";
  const nonce = h.get("x-karauti-nonce") ?? "";
  const parsed = JSON.parse(body) as Record<string, string>;
  const expected = createHmac("sha256", SECRET)
    .update([parsed.merchant_id, ts, nonce, "POST", url.pathname, createHash("sha256").update(body).digest("hex")].join("\n"))
    .digest("hex");
  if (parsed.merchant_id !== MERCHANT || h.get("x-karauti-signature") !== expected) return fail(401, "UNAUTHENTICATED", "Authentication failed.");
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return fail(401, "UNAUTHENTICATED", "Timestamp too old.");
  if (!nonce || seenNonces.has(nonce)) return fail(401, "UNAUTHENTICATED", "Nonce reused.");
  seenNonces.add(nonce);

  const ok = (data: unknown) => Response.json({ status: 1, data, meta: { unix_timestamp: Math.floor(Date.now() / 1000) } });
  if (url.pathname === "/api/v1/transaction") {
    if (refuseAllCreates) return fail(422, refuseAllCreates, "Refused.");
    const existing = remote.get(parsed.order_id!);
    if (existing) return ok(existing); // same order_id: the first order comes back, nothing is bought
    const mode = behaviour.get(parsed.sku!) ?? "ok";
    if (mode === "network") throw new TypeError("fetch failed");
    if (mode === "refuse") return fail(422, "INVALID_SKU", "No product with that code.");
    const r: Remote = {
      order_id: parsed.order_id!, trx_id: `K${++seq}TRX`, status: 0, failure_code: null, message: "The order is being processed. Wait for the webhook.",
      sku: parsed.sku!, target: parsed.user_id!, nickname: null, sn: null, fee: 0, balance: 4976, created_at: new Date().toISOString(),
    };
    remote.set(r.order_id, r);
    purchases.push(r.order_id);
    if (mode === "lost") throw new TypeError("fetch failed");
    if (mode === "error500") return fail(500, "SERVER_ERROR", "Ours.");
    return ok(r);
  }
  const m = url.pathname.match(/^\/api\/v1\/transaction\/([A-Za-z0-9._-]+)$/);
  if (m) {
    if (parsed.order_id && parsed.order_id !== m[1]) return fail(422, "INVALID_REQUEST", "order_id does not match the URL.");
    const r = remote.get(m[1]!);
    return r ? ok(r) : fail(404, "NOT_FOUND", "Not found");
  }
  if (url.pathname === "/api/v1/suppliers") return ok([{ code: "unipin", name: "UniPin", available: true, note: null, connected: true, cost_unit: "UP", products: 2, games: [{ code: "ff", name: "Free Fire", region: "BD", products: 2 }] }]);
  return fail(404, "NOT_FOUND", "No such endpoint.");
});

const setRemote = (ref: string, patch: Partial<Remote>) => Object.assign(remote.get(ref)!, patch);
const deliver = (ref: string) => setRemote(ref, { status: 1, nickname: "Rafi", sn: `SN-${ref}`, fee: 2, message: "The order completed." });

const { db } = await import("@/server/db");
const { createOrder, transitionOrder } = await import("@/server/orders/service");
const { dispatchFulfillment } = await import("@/server/payments/service");
const ad = await import("@/server/fulfillment/auto-delivery");
const { getKarautiSuppliers, getKarautiConfig } = await import("@/server/fulfillment/karauti");

const tag = Date.now();
const ids = { pkg: "", products: [] as string[] };

async function paidOrder(items: { packageId: string; quantity?: number; fields: Record<string, string> }[]) {
  const { order } = await createOrder({
    idempotencyKey: crypto.randomUUID(), userId: null, customerName: "Karauti Test", customerEmail: `kt-${tag}@example.com`,
    customerPhone: "9800000000", paymentMethod: "fonepay_qr", items: items.map((i) => ({ quantity: 1, ...i })),
  });
  await db.$transaction(async (tx) => {
    await transitionOrder(tx, { orderId: order.id, from: "PENDING_PAYMENT", to: "PENDING_VERIFICATION", actorId: null });
    await transitionOrder(tx, { orderId: order.id, from: "PENDING_VERIFICATION", to: "PAID", actorId: null, extra: { paymentVerifiedAt: new Date() } });
  });
  return order;
}
const rowsOf = (orderId: string) => db.supplierOrder.findMany({ where: { orderId }, orderBy: [{ unitIndex: "asc" }, { attempt: "asc" }] });
const statusOf = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status;
const notesOf = async (orderId: string) => (await db.orderNote.findMany({ where: { orderId } })).map((n) => `${n.visibility}:${n.body}`);
async function syncAll(orderId: string) {
  for (const r of await db.supplierOrder.findMany({ where: { orderId, superseded: false } })) await ad.syncSupplierOrder(r.id);
}
function webhook(body: object, secret = WHSEC) {
  const raw = JSON.stringify(body);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return new Request("https://store.test/api/webhooks/karauti", { method: "POST", body: raw, headers: { "X-Karauti-Signature": `t=${t},v1=${sig}` } });
}
const pkgByName = async (name: string) => (await db.productPackage.findFirstOrThrow({ where: { name, product: { id: { in: ids.products } } } })).id;

beforeAll(async () => {
  const category = await db.category.findFirstOrThrow();
  const p = await db.product.create({
    data: {
      name: `KT Free Fire Level Up Pass ${tag}`, slug: `kt-ff-level-up-${tag}`, categoryId: category.id, status: "ACTIVE",
      fulfillmentMode: "AUTOMATIC", fulfillmentProvider: "karauti",
      packages: {
        create: [
          { name: "Level Up Pass", code: "UNIFFLUP" },
          { name: "Offline", code: "UNIFFNET" },
          { name: "Lost answer", code: "UNIFFLOST" },
          { name: "Server error", code: "UNIFF500" },
          { name: "Refused", code: "BADSKU" },
          { name: "Lower case", code: "unipin.ff-25" },
        ].map((pk) => ({ name: pk.name, pricePaisa: 9900, costPaisa: 8000, supplierProductCode: pk.code })),
      },
      inputFields: { create: [{ key: "player_id", label: "Player ID", type: "NUMBER" as const, isRequired: true, sortOrder: 0 }] },
    },
    include: { packages: true },
  });
  ids.products.push(p.id);
  ids.pkg = p.packages.find((x) => x.name === "Level Up Pass")!.id;
  behaviour.set("UNIFFNET", "network");
  behaviour.set("UNIFFLOST", "lost");
  behaviour.set("UNIFF500", "error500");
  behaviour.set("BADSKU", "refuse");
});

beforeEach(() => {
  purchases.length = 0;
  process.env.KARAUTI_SECRET_KEY = SECRET;
});

afterAll(async () => {
  await db.order.deleteMany({ where: { items: { some: { productId: { in: ids.products } } } } });
  await db.product.deleteMany({ where: { id: { in: ids.products } } });
  await db.$disconnect();
});

describe("Karauti automatic delivery (real database, fake Karauti)", () => {
  it("signs requests the way Karauti checks them (suppliers list)", async () => {
    const suppliers = await getKarautiSuppliers(getKarautiConfig()!);
    expect(suppliers[0]).toMatchObject({ code: "unipin", connected: true, games: ["Free Fire"] });
  });

  it("delivers a paid order and completes it with the player name and serial", async () => {
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "1234567890" } }]);
    await dispatchFulfillment(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ provider: "karauti", status: "PROCESSING", productCode: "UNIFFLUP", playerId: "1234567890", externalRef: `${order.orderNumber}-1-1` });
    expect(purchases).toEqual([row!.externalRef]);

    deliver(row!.externalRef);
    await syncAll(order.id);
    const done = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.status).toBe("COMPLETED");
    expect(done.deliveryNote).toContain("Rafi");
    expect(done.deliveryNote).toContain(`SN-${row!.externalRef}`);
    expect((await rowsOf(order.id))[0]).toMatchObject({ status: "SUCCESS", transactionNo: `SN-${row!.externalRef}`, feeText: "2", providerNumber: expect.stringMatching(/^K\d+TRX$/) });
  });

  it("sends the product code exactly as typed (Karauti codes are case-sensitive)", async () => {
    const order = await paidOrder([{ packageId: await pkgByName("Lower case"), fields: { player_id: "1234567890" } }]);
    await dispatchFulfillment(order.id);
    expect((await rowsOf(order.id))[0]!.productCode).toBe("unipin.ff-25");
  });

  it("never buys twice: repeated and concurrent dispatches create one purchase per unit", async () => {
    const order = await paidOrder([{ packageId: ids.pkg, quantity: 2, fields: { player_id: "2222222222" } }]);
    await Promise.all([dispatchFulfillment(order.id), dispatchFulfillment(order.id), ad.startAutoDelivery(order.id)]);
    await dispatchFulfillment(order.id);
    const rows = await rowsOf(order.id);
    expect(rows.map((r) => r.unitIndex)).toEqual([1, 2]);
    expect(purchases.sort()).toEqual(rows.map((r) => r.externalRef).sort());
    deliver(rows[0]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    deliver(rows[1]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("no answer: the row waits and is re-sent with the SAME order_id", async () => {
    const order = await paidOrder([{ packageId: await pkgByName("Offline"), fields: { player_id: "3333333333" } }]);
    await dispatchFulfillment(order.id);
    let [row] = await rowsOf(order.id);
    expect(row!.status).toBe("SUBMITTING");
    expect(purchases).toHaveLength(0);
    behaviour.set("UNIFFNET", "ok");
    await ad.syncSupplierOrder(row!.id);
    await ad.syncSupplierOrder(row!.id);
    [row] = await rowsOf(order.id);
    expect(row!.status).toBe("PROCESSING");
    expect(purchases).toEqual([row!.externalRef]);
  });

  it("bought but the answer was lost (timeout or 500): re-sending returns the same order, no second purchase", async () => {
    for (const name of ["Lost answer", "Server error"]) {
      purchases.length = 0;
      const order = await paidOrder([{ packageId: await pkgByName(name), fields: { player_id: "4444444444" } }]);
      await dispatchFulfillment(order.id);
      const [row] = await rowsOf(order.id);
      expect(row!.status).toBe("SUBMITTING");
      expect(purchases).toEqual([row!.externalRef]);
      await ad.syncSupplierOrder(row!.id);
      expect((await rowsOf(order.id))[0]!.status).toBe("PROCESSING");
      expect(purchases).toHaveLength(1);
    }
  });

  it("a refusal of a re-send does not mark it failed when the first send went through", async () => {
    behaviour.set("UNIFFLOST", "lost");
    const order = await paidOrder([{ packageId: await pkgByName("Lost answer"), fields: { player_id: "4545454545" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    expect(row!.status).toBe("SUBMITTING"); // bought, but we never heard back
    refuseAllCreates = "SKU_UNAVAILABLE"; // the re-send is refused…
    try {
      await ad.syncSupplierOrder(row!.id);
    } finally {
      refuseAllCreates = null;
    }
    // …so the order is looked up, found, and followed — not marked failed (which would invite a second purchase).
    expect((await rowsOf(order.id))[0]!.status).toBe("PROCESSING");
    expect(purchases).toHaveLength(1);
  });

  it("a refusal for an order that never reached Karauti is a real failure", async () => {
    behaviour.set("UNIFFNET", "network");
    const order = await paidOrder([{ packageId: await pkgByName("Offline"), fields: { player_id: "4646464646" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    refuseAllCreates = "SKU_UNAVAILABLE";
    try {
      await ad.syncSupplierOrder(row!.id);
    } finally {
      refuseAllCreates = null;
    }
    expect((await rowsOf(order.id))[0]).toMatchObject({ status: "FAILED", errorCode: "SKU_UNAVAILABLE" });
    expect(purchases).toHaveLength(0);
  });

  it("a definite refusal fails at once and tells staff why", async () => {
    const order = await paidOrder([{ packageId: await pkgByName("Refused"), fields: { player_id: "5555555555" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ status: "FAILED", errorCode: "INVALID_SKU" });
    expect(purchases).toHaveLength(0);
    expect((await notesOf(order.id)).some((n) => n.includes("refused by Karauti") && n.includes("product code on this package is wrong"))).toBe(true);
    expect(await statusOf(order.id)).toBe("PROCESSING");
  });

  it("status 24 (checking) is never treated as failed and cannot be retried", async () => {
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "6666666666" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    setRemote(row!.externalRef, { status: 24, failure_code: "PROVIDER_AMBIGUOUS", message: "We are confirming it." });
    await syncAll(order.id);
    expect((await rowsOf(order.id))[0]!.status).toBe("ON_HOLD");
    expect((await notesOf(order.id)).some((n) => n.includes("do NOT buy it again"))).toBe(true);
    const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } });
    await expect(ad.retrySupplierOrder({ supplierOrderId: row!.id, actorId: admin.id, confirmedNotDelivered: true })).rejects.toThrow(/Only failed/);
    deliver(row!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("a failed top-up stays with staff; Retry buys again under a new order_id", async () => {
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "7777777777" } }]);
    await dispatchFulfillment(order.id);
    const [first] = await rowsOf(order.id);
    setRemote(first!.externalRef, { status: 23, failure_code: "MERCHANT_WALLET_INSUFFICIENT", message: "Not enough balance." });
    await syncAll(order.id);
    expect((await rowsOf(order.id))[0]).toMatchObject({ status: "FAILED", errorCode: "MERCHANT_WALLET_INSUFFICIENT" });
    expect((await notesOf(order.id)).some((n) => n.startsWith("INTERNAL:Automatic delivery FAILED") && n.includes("supplier wallet"))).toBe(true);
    expect(await statusOf(order.id)).toBe("PROCESSING");

    const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } });
    await ad.retrySupplierOrder({ supplierOrderId: first!.id, actorId: admin.id, confirmedNotDelivered: false });
    const rows = await rowsOf(order.id);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ externalRef: `${first!.externalRef}-r2`, attempt: 2, status: "PROCESSING" });
    expect(purchases).toEqual([first!.externalRef, `${first!.externalRef}-r2`]);
    await expect(ad.retrySupplierOrder({ supplierOrderId: first!.id, actorId: admin.id, confirmedNotDelivered: false })).rejects.toThrow(/already retried/);
    deliver(rows[1]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("a wrong key is refused without buying anything", async () => {
    process.env.KARAUTI_SECRET_KEY = "sk_live_wrong";
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "8888888888" } }]);
    await dispatchFulfillment(order.id);
    expect((await rowsOf(order.id))[0]).toMatchObject({ status: "FAILED", errorCode: "UNAUTHENTICATED" });
    expect(purchases).toHaveLength(0);
  });

  it("webhooks: bad signature and test payloads are rejected; content is never trusted, the order is re-read", async () => {
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "9898989898" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    const claim = { event: "order.updated", data: { order_id: row!.externalRef, trx_id: row!.providerOrderId, status: 1, sn: "FAKE" } };

    expect((await ad.handleKarautiWebhook(webhook(claim, "whsec_wrong"))).status).toBe(401);
    expect(await (await ad.handleKarautiWebhook(webhook({ ...claim, test: true }))).json()).toMatchObject({ ignored: "test" });
    // Signed, but Karauti itself still says "processing": the order must not complete.
    expect((await ad.handleKarautiWebhook(webhook(claim))).status).toBe(200);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    // Product-catalogue events are acknowledged and ignored.
    expect(await (await ad.handleKarautiWebhook(webhook({ event: "product.updated", data: { code: "UNIFFLUP" } }))).json()).toMatchObject({ ignored: true });

    deliver(row!.externalRef);
    expect((await ad.handleKarautiWebhook(webhook(claim))).status).toBe(200);
    const done = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.status).toBe("COMPLETED");
    expect(done.deliveryNote).not.toContain("FAKE");
  });

  it("a package set to Karauti goes to Karauti even when its product uses Botuwa", async () => {
    const category = await db.category.findFirstOrThrow();
    const p = await db.product.create({
      data: {
        name: `KT Mixed ${tag}`, slug: `kt-mixed-${tag}`, categoryId: category.id, status: "ACTIVE", fulfillmentMode: "AUTOMATIC", fulfillmentProvider: "botuwa",
        packages: {
          create: [
            { name: "25 Diamonds", pricePaisa: 3500, supplierProductCode: "UPFF25" },
            { name: "Weekly Lite", pricePaisa: 8000, supplierProductCode: "UNIFFWL", supplierProvider: "karauti" },
          ],
        },
        inputFields: { create: [{ key: "player_id", label: "Player ID", type: "NUMBER" as const, isRequired: true, sortOrder: 0 }] },
      },
      include: { packages: true },
    });
    ids.products.push(p.id);
    const lite = p.packages.find((x) => x.name === "Weekly Lite")!.id;
    const diamonds = p.packages.find((x) => x.name === "25 Diamonds")!.id;

    // Only the Karauti package: sent there and completed.
    const order = await paidOrder([{ packageId: lite, fields: { player_id: "1234567890" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ provider: "karauti", productCode: "UNIFFWL" });
    deliver(row!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");

    // Both packages (Botuwa not set up here): the Weekly Lite still goes to Karauti, the diamonds are left to staff.
    const mixed = await paidOrder([
      { packageId: diamonds, fields: { player_id: "1234567890" } },
      { packageId: lite, fields: { player_id: "1234567890" } },
    ]);
    await dispatchFulfillment(mixed.id);
    const rows = await rowsOf(mixed.id);
    expect(rows.map((r) => r.provider)).toEqual(["karauti"]);
    expect((await notesOf(mixed.id)).join("\n")).toMatch(/25 Diamonds: Botuwa is not set up/);
    deliver(rows[0]!.externalRef);
    await syncAll(mixed.id);
    expect(await statusOf(mixed.id)).toBe("PROCESSING"); // diamonds still need staff

    // The database only accepts known services.
    await expect(db.productPackage.update({ where: { id: lite }, data: { supplierProvider: "acme" } })).rejects.toThrow();
  });

  it("store cards say INSTANT only for products delivered through a service that is set up", async () => {
    const { listProducts } = await import("@/server/catalog/queries");
    const find = async () => (await listProducts({ q: `KT Free Fire Level Up Pass ${tag}` }))[0];
    expect((await find())?.instant).toBe(true);
    const card = (await find()) as Record<string, unknown>;
    expect(card.fulfillmentProvider).toBeUndefined(); // the supplier is not sent to the browser
    const key = process.env.KARAUTI_SECRET_KEY;
    delete process.env.KARAUTI_SECRET_KEY; // not set up → no promise of instant delivery
    expect((await find())?.instant).toBe(false);
    // Staff choice wins over the automatic rule, for both badges.
    await db.product.update({ where: { id: ids.products[0] }, data: { instantBadge: "show", dealBadge: "show" } });
    expect(await find()).toMatchObject({ instant: true, deal: true });
    process.env.KARAUTI_SECRET_KEY = key;
    await db.product.update({ where: { id: ids.products[0] }, data: { instantBadge: "hide", dealBadge: "hide" } });
    expect(await find()).toMatchObject({ instant: false, deal: false });
    await db.product.update({ where: { id: ids.products[0] }, data: { instantBadge: "auto", dealBadge: "auto" } });
    expect(await find()).toMatchObject({ instant: true, deal: false }); // no compare-at price on its packages
    await expect(db.product.update({ where: { id: ids.products[0] }, data: { instantBadge: "maybe" } })).rejects.toThrow();
    await db.product.update({ where: { id: ids.products[0] }, data: { cardLabel: "Auto Delivery" } });
    expect((await find())?.cardLabel).toBe("Auto Delivery");
  });

  it("without Karauti keys the order is left to staff with a note", async () => {
    delete process.env.KARAUTI_SECRET_KEY;
    const order = await paidOrder([{ packageId: ids.pkg, fields: { player_id: "1212121212" } }]);
    await dispatchFulfillment(order.id);
    expect(await rowsOf(order.id)).toHaveLength(0);
    expect(await statusOf(order.id)).toBe("PAID");
    expect((await notesOf(order.id)).some((n) => n.includes("Karauti is not set up on the server"))).toBe(true);
  });
});
