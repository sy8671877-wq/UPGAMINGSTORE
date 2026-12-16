// Integration tests for automatic delivery through Botuwa against the real database in DATABASE_URL
// (development database only). Botuwa's HTTP API is replaced by an in-memory fake.
import "dotenv/config";
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }), cookies: async () => ({ get: () => undefined }) }));

process.env.BOTUWA_API_KEY = "mk_live_integration";
process.env.BOTUWA_WEBHOOK_SECRET = "whsec_botuwa_integration";
process.env.BOTUWA_BASE_URL = "https://botuwa.test/api/v1";

// ── Fake Botuwa ──────────────────────────────────────────────────────────────
type Remote = { id: string; number: string; status: string; product_code: string; player_id: string; external_ref: string; error: { code: string; message: string } | null; transaction_no: string | null };
const remote = new Map<string, Remote>(); // by external_ref
const createdKeys: string[] = [];
let seq = 0;
/** What the next create for a product code does: "ok" (queued), "network" (no answer), "refuse" (404). */
const behaviour = new Map<string, "ok" | "network" | "refuse">();

const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== "https://botuwa.test") return realFetch(input, init);
  if (new Headers(init?.headers).get("authorization") !== "Bearer mk_live_integration") {
    return Response.json({ error: { code: "INVALID_API_KEY", message: "bad key" } }, { status: 401 });
  }
  const view = (r: Remote) => ({
    id: r.id, number: r.number, status: r.status, hold_reason: null, product: { code: r.product_code, name: "Item", game: "Free Fire" },
    player_id: r.player_id, player_name: r.player_id === "11111111" ? "EverestKing" : null, external_ref: r.external_ref, fee: "2.00", cost: "20.00",
    cost_currency: "UP", transaction_no: r.transaction_no, reference: null, serial: null, error: r.error,
  });
  if (init?.method === "POST" && url.pathname === "/api/v1/orders") {
    const key = new Headers(init.headers).get("idempotency-key") ?? "";
    const body = JSON.parse(String(init.body));
    const mode = behaviour.get(body.product_code) ?? "ok";
    if (mode === "network") throw new TypeError("fetch failed");
    if (mode === "refuse") return Response.json({ error: { code: "PRODUCT_NOT_FOUND", message: "Unknown product" } }, { status: 404 });
    const existing = remote.get(key);
    if (existing) return Response.json(view(existing), { status: 200, headers: { "Idempotent-Replayed": "true" } });
    createdKeys.push(key);
    const r: Remote = { id: `cm${Date.now().toString(36)}${++seq}`, number: `MK${seq}`, status: "queued", product_code: body.product_code, player_id: body.zone_id ? `${body.player_id} (${body.zone_id})` : body.player_id, external_ref: key, error: null, transaction_no: null };
    remote.set(key, r);
    return Response.json(view(r), { status: 201 });
  }
  const m = url.pathname.match(/^\/api\/v1\/orders\/([A-Za-z0-9_-]+)$/);
  if (m && (init?.method ?? "GET") === "GET") {
    const r = remote.get(m[1]!) ?? [...remote.values()].find((x) => x.id === m[1]);
    return r ? Response.json(view(r)) : Response.json({ error: { code: "NOT_FOUND", message: "nope" } }, { status: 404 });
  }
  if (init?.method === "POST" && url.pathname === "/api/v1/nickname") {
    const body = JSON.parse(String(init.body));
    const id = body.player_id ?? body.user_id;
    if (id === "99999999") throw new TypeError("fetch failed"); // the lookup service is unreachable
    return Response.json(id === "11111111" ? { ok: true, player_name: "EverestKing" } : { ok: false, player_name: null, error: "Invalid player ID.", code: "INVALID_PLAYER_ID" });
  }
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "unexpected" } }, { status: 500 });
});

const deliver = (ref: string) => Object.assign(remote.get(ref)!, { status: "success", transaction_no: `UP${ref.length}${seq}` });
const fail = (ref: string, code: string) => Object.assign(remote.get(ref)!, { status: "failed", error: { code, message: code } });

const { db } = await import("@/server/db");
const { createOrder, OrderError, transitionOrder } = await import("@/server/orders/service");
const { dispatchFulfillment } = await import("@/server/payments/service");
const ad = await import("@/server/fulfillment/auto-delivery");
const { checkPlayerNameAction } = await import("@/app/actions/name-check");
const { assertPlayersExist } = await import("@/server/fulfillment/player-check");

const tag = Date.now();
const ids = { ffPkg: "", mlPkg: "", noCodePkg: "", manualPkg: "", products: [] as string[] };

async function paidOrder(items: { packageId: string; quantity?: number; fields: Record<string, string> }[]) {
  const { order } = await createOrder({
    idempotencyKey: crypto.randomUUID(), userId: null, customerName: "Botuwa Test", customerEmail: `bt-${tag}@example.com`,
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
function signed(body: object, secret = "whsec_botuwa_integration") {
  const raw = JSON.stringify(body);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return new Request("https://store.test/api/webhooks/botuwa", { method: "POST", body: raw, headers: { "X-Megaknight-Signature": `t=${t},v1=${sig}` } });
}

beforeAll(async () => {
  const category = await db.category.findFirstOrThrow();
  const mk = async (name: string, auto: boolean, packages: { name: string; code: string | null }[], fields: { key: string; label: string }[], nameCheck: string | null = null) => {
    const p = await db.product.create({
      data: {
        name: `${name} ${tag}`, slug: `bt-${name.toLowerCase().replace(/\W+/g, "-")}-${tag}`, categoryId: category.id, status: "ACTIVE",
        fulfillmentMode: auto ? "AUTOMATIC" : "MANUAL", fulfillmentProvider: auto ? "botuwa" : "manual", nameCheck,
        packages: { create: packages.map((pk) => ({ name: pk.name, pricePaisa: 3500, costPaisa: 2800, supplierProductCode: pk.code })) },
        inputFields: { create: fields.map((f, i) => ({ key: f.key, label: f.label, type: "NUMBER" as const, isRequired: true, sortOrder: i })) },
      },
      include: { packages: true },
    });
    ids.products.push(p.id);
    return p;
  };
  const ff = await mk("BT Free Fire", true, [{ name: "25 Diamonds", code: "UPFF25" }, { name: "No code", code: null }, { name: "Refused", code: "BADCODE" }, { name: "Offline", code: "UPFFNET" }], [{ key: "player_id", label: "Player ID" }], "botuwa:game:free-fire");
  ids.ffPkg = ff.packages.find((p) => p.name === "25 Diamonds")!.id;
  ids.noCodePkg = ff.packages.find((p) => p.name === "No code")!.id;
  behaviour.set("BADCODE", "refuse");
  const ml = await mk("BT MLBB", true, [{ name: "86 Diamonds", code: "SOML86" }], [{ key: "player_id", label: "User ID" }, { key: "zone_id", label: "Zone ID" }]);
  ids.mlPkg = ml.packages[0]!.id;
  const manual = await mk("BT Manual", false, [{ name: "Gift card", code: null }], []);
  ids.manualPkg = manual.packages[0]!.id;
});

beforeEach(() => {
  createdKeys.length = 0;
  process.env.BOTUWA_API_KEY = "mk_live_integration";
});

afterAll(async () => {
  // Remove everything this file created, so test orders never show up in the admin screens.
  await db.order.deleteMany({ where: { items: { some: { productId: { in: ids.products } } } } });
  await db.product.deleteMany({ where: { id: { in: ids.products } } });
  await db.$disconnect();
});

const pkgByName = async (name: string) => (await db.productPackage.findFirstOrThrow({ where: { name, product: { id: { in: ids.products } } } })).id;

describe("Botuwa automatic delivery (real database, fake Botuwa)", () => {
  it("delivers a paid order automatically and completes it with the player name and transaction", async () => {
    const order = await paidOrder([{ packageId: ids.ffPkg, fields: { player_id: "11111111" } }]);
    await dispatchFulfillment(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ status: "QUEUED", productCode: "UPFF25", playerId: "11111111", externalRef: `${order.orderNumber}-1-1` });
    expect(createdKeys).toEqual([row!.externalRef]);

    deliver(row!.externalRef);
    await syncAll(order.id);
    const done = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.status).toBe("COMPLETED");
    expect(done.completedAt).not.toBeNull();
    expect(done.deliveryNote).toContain("EverestKing");
    expect(done.deliveryNote).toMatch(/transaction UP/);
    expect((await notesOf(order.id)).some((n) => n.startsWith("CUSTOMER:Delivered automatically"))).toBe(true);
  });

  it("never buys twice: repeated and concurrent dispatches create one purchase per unit", async () => {
    const order = await paidOrder([{ packageId: ids.ffPkg, quantity: 2, fields: { player_id: "22222222" } }]);
    await Promise.all([dispatchFulfillment(order.id), dispatchFulfillment(order.id), ad.startAutoDelivery(order.id)]);
    await dispatchFulfillment(order.id);
    const rows = await rowsOf(order.id);
    expect(rows.map((r) => r.unitIndex)).toEqual([1, 2]);
    expect(new Set(createdKeys)).toEqual(new Set(rows.map((r) => r.externalRef)));
    expect(createdKeys).toHaveLength(2);
    // Only one unit delivered: the order must wait for the other.
    deliver(rows[0]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    deliver(rows[1]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("an unanswered request is re-sent with the SAME key, never as a new purchase", async () => {
    const offline = await pkgByName("Offline");
    behaviour.set("UPFFNET", "network");
    const order = await paidOrder([{ packageId: offline, fields: { player_id: "33333333" } }]);
    await dispatchFulfillment(order.id);
    let [row] = await rowsOf(order.id);
    expect(row!.status).toBe("SUBMITTING");
    expect(await statusOf(order.id)).toBe("PROCESSING");
    expect(createdKeys).toHaveLength(0);

    behaviour.set("UPFFNET", "ok");
    await ad.syncSupplierOrder(row!.id);
    await ad.syncSupplierOrder(row!.id);
    [row] = await rowsOf(order.id);
    expect(row!.status).toBe("QUEUED");
    expect(createdKeys).toEqual([row!.externalRef]);
    expect(await rowsOf(order.id)).toHaveLength(1);
  });

  it("a failed top-up stays with staff, and Retry places a new purchase with a new reference", async () => {
    const order = await paidOrder([{ packageId: ids.ffPkg, fields: { player_id: "44444444" } }]);
    await dispatchFulfillment(order.id);
    const [first] = await rowsOf(order.id);
    fail(first!.externalRef, "INSUFFICIENT_SUPPLIER_BALANCE");
    await syncAll(order.id);
    expect((await rowsOf(order.id))[0]!.status).toBe("FAILED");
    expect(await statusOf(order.id)).toBe("PROCESSING");
    expect((await notesOf(order.id)).some((n) => n.startsWith("INTERNAL:Automatic delivery FAILED") && n.includes("wallet is too low"))).toBe(true);

    const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } });
    await ad.retrySupplierOrder({ supplierOrderId: first!.id, actorId: admin.id, confirmedNotDelivered: false });
    await expect(ad.retrySupplierOrder({ supplierOrderId: first!.id, actorId: admin.id, confirmedNotDelivered: false })).rejects.toThrow(OrderError);
    const rows = await rowsOf(order.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.superseded).toBe(true);
    expect(rows[1]).toMatchObject({ attempt: 2, externalRef: `${first!.externalRef}-r2`, status: "QUEUED" });
    deliver(rows[1]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("when the supplier may have been charged, Retry needs staff to confirm they checked", async () => {
    const order = await paidOrder([{ packageId: ids.ffPkg, fields: { player_id: "55555555" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    fail(row!.externalRef, "RESULT_UNKNOWN");
    await syncAll(order.id);
    const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } });
    await expect(ad.retrySupplierOrder({ supplierOrderId: row!.id, actorId: admin.id, confirmedNotDelivered: false })).rejects.toThrow(/history/);
    await ad.retrySupplierOrder({ supplierOrderId: row!.id, actorId: admin.id, confirmedNotDelivered: true });
    expect(await rowsOf(order.id)).toHaveLength(2);
  });

  it("a refused request (wrong product code) fails at once without buying", async () => {
    const order = await paidOrder([{ packageId: await pkgByName("Refused"), fields: { player_id: "66666666" } }]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ status: "FAILED", errorCode: "PRODUCT_NOT_FOUND" });
    expect(createdKeys).toHaveLength(0);
    expect(await statusOf(order.id)).toBe("PROCESSING");
  });

  it("sends Mobile Legends zone IDs and skips packages without a product code", async () => {
    const order = await paidOrder([
      { packageId: ids.mlPkg, fields: { player_id: "12345678", zone_id: "2001" } },
      { packageId: ids.noCodePkg, fields: { player_id: "77777777" } },
    ]);
    await dispatchFulfillment(order.id);
    const rows = await rowsOf(order.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ productCode: "SOML86", playerId: "12345678", zoneId: "2001" });
    expect(remote.get(rows[0]!.externalRef)!.player_id).toBe("12345678 (2001)");
    expect((await notesOf(order.id)).some((n) => n.includes("no Botuwa product code"))).toBe(true);
    deliver(rows[0]!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING"); // the code-less item still needs staff
  });

  it("an order with manual items is not completed automatically", async () => {
    const order = await paidOrder([
      { packageId: ids.ffPkg, fields: { player_id: "88888888" } },
      { packageId: ids.manualPkg, fields: {} },
    ]);
    await dispatchFulfillment(order.id);
    const [row] = await rowsOf(order.id);
    deliver(row!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("PROCESSING");
    expect((await notesOf(order.id)).some((n) => n.includes("Deliver the remaining manual items"))).toBe(true);
  });

  it("without a Botuwa key nothing is sent and the order stays Paid for manual delivery", async () => {
    delete process.env.BOTUWA_API_KEY;
    const order = await paidOrder([{ packageId: ids.ffPkg, fields: { player_id: "99999999" } }]);
    await dispatchFulfillment(order.id);
    expect(await rowsOf(order.id)).toHaveLength(0);
    expect(await statusOf(order.id)).toBe("PAID");
    expect((await notesOf(order.id)).some((n) => n.includes("Botuwa is not set up"))).toBe(true);
  });

  it("a paid order placed while the product was manual can be switched to automatic delivery once", async () => {
    const category = await db.category.findFirstOrThrow();
    const late = await db.product.create({
      data: {
        name: `BT Late switch ${tag}`, slug: `bt-late-switch-${tag}`, categoryId: category.id, status: "ACTIVE", fulfillmentMode: "MANUAL", fulfillmentProvider: "manual",
        packages: { create: [{ name: "Late 25", pricePaisa: 3500, costPaisa: 2800, supplierProductCode: "UPFF25" }] },
        inputFields: { create: [{ key: "player_id", label: "Player ID", type: "NUMBER", isRequired: true, sortOrder: 0 }] },
      },
      include: { packages: true },
    });
    ids.products.push(late.id);
    const admin = await db.user.findFirstOrThrow({ where: { role: { name: { in: ["super_admin", "admin"] } } } }).catch(() => db.user.findFirstOrThrow());
    const order = await paidOrder([{ packageId: late.packages[0]!.id, fields: { player_id: "12121212" } }]);
    await dispatchFulfillment(order.id);
    expect(await statusOf(order.id)).toBe("PAID"); // manual product: nothing sent

    // Still manual: switching is refused.
    await expect(ad.switchOrderToAutoDelivery(order.id, admin.id)).rejects.toThrow(/set to automatic delivery/);

    await db.product.update({ where: { id: late.id }, data: { fulfillmentMode: "AUTOMATIC", fulfillmentProvider: "botuwa" } });
    const res = await ad.switchOrderToAutoDelivery(order.id, admin.id);
    expect(res).toMatchObject({ switched: 1, sent: 1 });
    expect(await statusOf(order.id)).toBe("PROCESSING");
    const [row] = await rowsOf(order.id);
    expect(row).toMatchObject({ productCode: "UPFF25", playerId: "12121212" });
    expect(createdKeys).toEqual([row!.externalRef]);
    expect(await db.adminActivityLog.count({ where: { entityId: order.id, action: "fulfillment.switch_auto" } })).toBe(1);

    // A second press does nothing.
    await expect(ad.switchOrderToAutoDelivery(order.id, admin.id)).rejects.toThrow();
    expect(createdKeys).toHaveLength(1);

    deliver(row!.externalRef);
    await syncAll(order.id);
    expect(await statusOf(order.id)).toBe("COMPLETED");
  });

  it("does not dispatch unpaid orders", async () => {
    const { order } = await createOrder({
      idempotencyKey: crypto.randomUUID(), userId: null, customerName: "Botuwa Test", customerEmail: `bt-${tag}@example.com`,
      customerPhone: "9800000000", paymentMethod: "fonepay_qr", items: [{ packageId: ids.ffPkg, quantity: 1, fields: { player_id: "10101010" } }],
    });
    await dispatchFulfillment(order.id);
    expect(await rowsOf(order.id)).toHaveLength(0);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");
  });

  describe("webhook", () => {
    it("rejects a bad signature", async () => {
      const res = await ad.handleBotuwaWebhook(signed({ event: "order.succeeded", data: {} }, "whsec_wrong"));
      expect(res.status).toBe(400);
    });

    it("does not trust the body: a 'success' event for a still-queued order changes nothing", async () => {
      const order = await paidOrder([{ packageId: ids.ffPkg, fields: { player_id: "12121212" } }]);
      await dispatchFulfillment(order.id);
      const [row] = await rowsOf(order.id);
      const res = await ad.handleBotuwaWebhook(signed({ event: "order.succeeded", data: { id: row!.providerOrderId, external_ref: row!.externalRef, status: "success" } }));
      expect(res.status).toBe(200);
      expect((await rowsOf(order.id))[0]!.status).toBe("QUEUED");
      expect(await statusOf(order.id)).toBe("PROCESSING");

      deliver(row!.externalRef);
      const res2 = await ad.handleBotuwaWebhook(signed({ event: "order.succeeded", data: { id: row!.providerOrderId } }));
      expect(res2.status).toBe(200);
      expect(await statusOf(order.id)).toBe("COMPLETED");
    });

    it("acknowledges events for unknown orders", async () => {
      const res = await ad.handleBotuwaWebhook(signed({ event: "order.updated", data: { id: "cmunknown", external_ref: "SOMEONE-ELSE-1" } }));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ ignored: true });
    });
  });

  describe("player name check", () => {
    it("shows the in-game name for a valid ID and a friendly message otherwise", async () => {
      const slug = (await db.product.findFirstOrThrow({ where: { id: { in: ids.products }, nameCheck: { not: null } } })).slug;
      expect(await checkPlayerNameAction(slug, { player_id: "11111111" })).toEqual({ ok: true, playerName: "EverestKing" });
      expect(await checkPlayerNameAction(slug, { player_id: "13131313" })).toMatchObject({ ok: false, wrongId: true, message: expect.stringMatching(/No player found/) });
      expect(await checkPlayerNameAction(slug, { player_id: "abc" })).toMatchObject({ ok: false });
    });

    it("refuses an order for a player ID that does not exist, but not when the check can't run", async () => {
      expect(await assertPlayersExist([{ packageId: ids.ffPkg, fields: { player_id: "11111111" } }])).toEqual({ ok: true });
      expect(await assertPlayersExist([{ packageId: ids.ffPkg, fields: { player_id: "13131314" } }])).toMatchObject({ ok: false, message: expect.stringMatching(/No player found/) });
      expect(await assertPlayersExist([{ packageId: ids.ffPkg, fields: { player_id: "12ab" } }])).toMatchObject({ ok: false });
      // Lookup unreachable: we can't say the ID is wrong, so the order may go ahead (and the page says to double-check).
      expect(await assertPlayersExist([{ packageId: ids.ffPkg, fields: { player_id: "99999999" } }])).toEqual({ ok: true });
      expect(await checkPlayerNameAction((await db.product.findFirstOrThrow({ where: { id: { in: ids.products }, nameCheck: { not: null } } })).slug, { player_id: "99999999" })).not.toHaveProperty("wrongId", true);
      // Products without a name check are never blocked.
      expect(await assertPlayersExist([{ packageId: ids.mlPkg, fields: { player_id: "13131314", zone_id: "1" } }, { packageId: ids.manualPkg, fields: {} }])).toEqual({ ok: true });
    });

    it("is not available for products without a name check", async () => {
      const slug = (await db.product.findFirstOrThrow({ where: { id: { in: ids.products }, nameCheck: null, fulfillmentProvider: "manual" } })).slug;
      expect(await checkPlayerNameAction(slug, { player_id: "11111111" })).toMatchObject({ ok: false });
    });
  });
});
