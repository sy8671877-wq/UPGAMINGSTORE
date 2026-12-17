import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { FieldValue } from "@/domain/input-fields";
import { db } from "../db";
import { audit } from "../audit";
import { emit } from "../events";
import { OrderError, transitionOrder } from "../orders/service";
import { getBotuwaConfig, verifyBotuwaSignature } from "./botuwa";
import { getKarautiConfig, KARAUTI_PROVIDER_ID, verifyKarautiSignature } from "./karauti";
import { SupplierApiError } from "./supplier-error";
import { explainFailure, getSupplier, SUPPLIERS, supplierLabel, type RemoteState, type SupplierAdapter } from "./suppliers";

export { explainFailure } from "./suppliers";

/**
 * Automatic delivery through a top-up automation service (Botuwa or Karauti, chosen per product).
 *
 * Flow: an order becomes PAID → every AUTOMATIC line is split into one supplier order per unit → the
 * order moves to PROCESSING → each unit is sent with a stable reference (Botuwa: Idempotency-Key,
 * Karauti: order_id) → status is followed by webhook and by polling → when every unit is delivered the
 * order is COMPLETED.
 *
 * Safety rules:
 *  - a supplier order row is saved BEFORE the request, and its reference is used as the service's
 *    idempotency reference, so a crash, timeout or double click can only ever repeat the SAME purchase;
 *  - an unknown outcome (timeout / 5xx / 429) is never treated as failed: the row stays SUBMITTING and
 *    the same request is re-sent later;
 *  - a new purchase for the same unit is only made when a person presses Retry on a FAILED attempt;
 *  - anything that is not clearly delivered stays with staff: the order remains PROCESSING and an
 *    internal note explains what happened. Orders are never completed on webhook content alone —
 *    the order is always re-read from the service's API.
 */

type Tx = Prisma.TransactionClient;
type SupplierOrderRow = Prisma.SupplierOrderGetPayload<object>;

const ACTIVE = ["SUBMITTING", "QUEUED", "PROCESSING", "ON_HOLD"] as const;
/** Failure codes where the supplier may have been charged: staff must check before buying again. */
export const UNSURE_FAILURE_CODES = new Set(["TIMEOUT", "RESULT_UNKNOWN", "SUPPLIER_ERROR", "UNAUTHENTICATED"]);

/** After a 401 the service is left alone for 5 minutes (Karauti locks an address out after 20 failures). */
const paused = new Map<string, number>();
const isPaused = (id: string) => (paused.get(id) ?? 0) > Date.now();
function notePauseIfAuthError(provider: string, err: unknown) {
  if (err instanceof SupplierApiError && err.status === 401) paused.set(provider, Date.now() + 5 * 60_000);
}

/** Reads the player ID (and Mobile Legends zone ID) the customer typed for this order line. */
export function extractPlayer(fields: FieldValue[]): { playerId: string; zoneId: string | null } | { error: string } {
  const byKey = new Map(fields.map((f) => [f.key, (f.value ?? "").trim()]));
  let player = byKey.get("player_id") ?? byKey.get("user_id") ?? byKey.get("uid") ?? fields[0]?.value?.trim() ?? "";
  let zone = byKey.get("zone_id") ?? byKey.get("server_id") ?? byKey.get("zone") ?? null;
  const combined = player.match(/^(\d{5,15})\s*\((\d{1,6})\)$/); // "123456789 (1234)"
  if (combined) [player, zone] = [combined[1]!, zone || combined[2]!];
  player = player.replace(/\s+/g, "");
  zone = zone ? zone.replace(/\s+/g, "") : null;
  if (!/^\d{5,15}$/.test(player)) return { error: `Player ID "${player.slice(0, 20)}" is not 5–15 digits.` };
  if (zone && !/^\d{1,6}$/.test(zone)) return { error: `Zone ID "${zone.slice(0, 10)}" is not 1–6 digits.` };
  return { playerId: player, zoneId: zone || null };
}

async function systemNote(orderId: string, body: string, visibility: "INTERNAL" | "CUSTOMER" = "INTERNAL", tx: Tx | typeof db = db) {
  await tx.orderNote.create({ data: { orderId, authorId: null, visibility, body: body.slice(0, 2000) } });
}

type ItemRef = { fulfillmentMode: string; product: { fulfillmentProvider: string }; package: { supplierProvider: string | null } };

/**
 * The API an order line goes to: the one chosen on its package. The product's value is only a
 * fallback for packages saved before the choice moved to each package.
 */
export function itemProvider(item: Pick<ItemRef, "product" | "package">): string {
  return item.package.supplierProvider || item.product.fulfillmentProvider;
}

export function isAutoDeliveryItem(item: ItemRef) {
  return item.fulfillmentMode === "AUTOMATIC" && !!getSupplier(itemProvider(item));
}

/** A manual line whose product is now set to automatic delivery (e.g. ordered before the switch). */
export function isSwitchableToAutoItem(item: ItemRef & { product: { fulfillmentMode: string } }) {
  return item.fulfillmentMode === "MANUAL" && item.product.fulfillmentMode === "AUTOMATIC" && !!getSupplier(itemProvider(item));
}

/** "Botuwa", "Karauti" or "Botuwa and Karauti" for the given provider ids. */
export function supplierNames(ids: Iterable<string>) {
  const labels = [...new Set([...ids].map((id) => supplierLabel(id)))];
  return labels.length ? labels.join(" and ") : "the supplier";
}

/**
 * Admin-only: turns the manual lines of a paid order into automatic ones (their product has since been
 * switched to automatic delivery), then sends them. Staff must not have delivered them by hand already.
 */
export async function switchOrderToAutoDelivery(orderId: string, actorId: string): Promise<{ switched: number; sent: number; problems: string[] }> {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { product: true, package: true } } } });
  if (order.status !== "PAID" && order.status !== "PROCESSING") throw new OrderError("Only Paid or Processing orders can be delivered automatically.");
  const items = order.items.filter(isSwitchableToAutoItem);
  if (items.length === 0) throw new OrderError("No item in this order belongs to a product set to automatic delivery.");
  const notReady = [...new Set(items.map((i) => getSupplier(itemProvider(i))!).filter((s) => !s.configured()))];
  if (notReady.length) throw new OrderError(notReady.map((s) => `${s.label} is not set up on the server (${s.envNames}).`).join(" "));
  const ids = items.map((i) => i.id);
  const names = supplierNames(items.map(itemProvider));
  await db.$transaction(async (tx) => {
    const res = await tx.orderItem.updateMany({ where: { id: { in: ids }, orderId, fulfillmentMode: "MANUAL" }, data: { fulfillmentMode: "AUTOMATIC" } });
    if (res.count === 0) throw new OrderError("These items were already switched.");
    await systemNote(orderId, `${res.count} item(s) switched from manual to automatic delivery (${names}) by staff.`, "INTERNAL", tx);
    await audit(
      { actorId, action: "fulfillment.switch_auto", entityType: "Order", entityId: orderId, summary: `${order.orderNumber}: ${res.count} item(s) switched to automatic delivery`, metadata: { itemIds: ids } },
      tx,
    );
  });
  const res = await startAutoDelivery(orderId, { actorId });
  return { switched: ids.length, ...res };
}

/**
 * Sends every not-yet-sent automatic unit of a paid order to its service. Safe to call many times (each
 * unit is only ever created once). Called after payment confirmation and by the admin "Send now" button.
 */
export async function startAutoDelivery(orderId: string, opts: { actorId?: string | null } = {}): Promise<{ sent: number; problems: string[] }> {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { product: true, package: true }, orderBy: { id: "asc" } }, supplierOrders: true },
  });
  const autoItems = order.items.filter(isAutoDeliveryItem);
  if (autoItems.length === 0) return { sent: 0, problems: [] };
  if (order.status !== "PAID" && order.status !== "PROCESSING") return { sent: 0, problems: [] };

  // No service behind any automatic line is set up: leave the whole order to staff.
  const services = [...new Set(autoItems.map((i) => getSupplier(itemProvider(i))!))];
  if (services.every((s) => !s.configured())) {
    const msg = `Automatic delivery was skipped because ${services.map((s) => `${s.label} is not set up on the server (${s.envNames})`).join(" and ")}. Deliver this order manually.`;
    if (!(await db.orderNote.findFirst({ where: { orderId, body: msg } }))) await systemNote(orderId, msg);
    return { sent: 0, problems: [msg] };
  }

  const problems: string[] = [];
  const plans: Prisma.SupplierOrderCreateManyInput[] = [];
  autoItems.forEach((item) => {
    const supplier = getSupplier(itemProvider(item))!;
    const position = order.items.findIndex((i) => i.id === item.id) + 1;
    if (!supplier.configured()) {
      problems.push(`${item.productName} – ${item.packageName}: ${supplier.label} is not set up on the server (${supplier.envNames}).`);
      return;
    }
    const code = supplier.normalizeCode(item.package.supplierProductCode);
    if (!code) {
      problems.push(`${item.productName} – ${item.packageName}: no ${supplier.label} product code on this package.`);
      return;
    }
    const player = extractPlayer(item.fieldValues as FieldValue[]);
    if ("error" in player) {
      problems.push(`${item.productName} – ${item.packageName}: ${player.error}`);
      return;
    }
    for (let unit = 1; unit <= item.quantity; unit++) {
      if (order.supplierOrders.some((s) => s.orderItemId === item.id && s.unitIndex === unit)) continue;
      plans.push({
        orderId,
        orderItemId: item.id,
        provider: supplier.id,
        unitIndex: unit,
        attempt: 1,
        externalRef: `${order.orderNumber}-${position}-${unit}`,
        productCode: code,
        playerId: player.playerId,
        zoneId: player.zoneId,
      });
    }
  });

  if (plans.length === 0 && problems.length === 0) return { sent: 0, problems }; // everything already sent

  let movedToProcessing = false;
  try {
    await db.$transaction(async (tx) => {
      if (order.status === "PAID") {
        await transitionOrder(tx, {
          orderId,
          from: "PAID",
          to: "PROCESSING",
          actorId: opts.actorId ?? null,
          note: plans.length ? "Your top-up is being delivered automatically." : null,
          customerVisible: true,
        });
        movedToProcessing = true;
      }
      if (plans.length) await tx.supplierOrder.createMany({ data: plans });
      if (problems.length) {
        await systemNote(orderId, `Automatic delivery could not send some items — deliver them manually:\n• ${problems.join("\n• ")}`, "INTERNAL", tx);
      }
      await audit(
        {
          actorId: opts.actorId ?? null,
          action: "fulfillment.dispatch",
          entityType: "Order",
          entityId: orderId,
          summary: `${order.orderNumber}: ${plans.length} top-up(s) sent to ${supplierNames(plans.map((p) => p.provider))}${problems.length ? `, ${problems.length} problem(s)` : ""}`,
          metadata: { refs: plans.map((p) => p.externalRef) },
        },
        tx,
      );
    });
  } catch (err) {
    // Another request moved the order or created the same rows first: it owns the dispatch.
    if (err instanceof OrderError || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) return { sent: 0, problems };
    throw err;
  }
  if (movedToProcessing) emit({ type: "order.status_changed", orderId, orderNumber: order.orderNumber, from: "PAID", to: "PROCESSING" });

  const rows = await db.supplierOrder.findMany({ where: { externalRef: { in: plans.map((p) => p.externalRef) } } });
  let changed = false;
  for (const row of rows) changed = (await submitSupplierOrder(row)) || changed;
  if (changed) await reconcileOrder(orderId);
  return { sent: rows.length, problems };
}

/** Sends (or re-sends, with the same reference) one saved supplier order. Returns true when its status changed. */
async function submitSupplierOrder(row: SupplierOrderRow): Promise<boolean> {
  const supplier = getSupplier(row.provider);
  if (!supplier?.configured()) return false;
  try {
    return await applyRemote(row, supplier, await supplier.submit(row));
  } catch (err) {
    notePauseIfAuthError(supplier.id, err);
    if (err instanceof SupplierApiError && !err.retryable) {
      // A definite refusal: nothing was bought under this reference.
      await db.supplierOrder.update({
        where: { id: row.id },
        data: { status: "FAILED", providerStatus: "refused", errorCode: err.code, errorMessage: err.message.slice(0, 300), lastCheckedAt: new Date() },
      });
      await systemNote(row.orderId, `Automatic delivery refused by ${supplier.label} (${row.externalRef}): ${explainFailure(err.code, err.message, supplier.id)}`);
      return true;
    }
    // Unknown outcome: keep SUBMITTING; the background sync re-sends the SAME request later.
    console.error(`[${supplier.id}] submit failed, will retry with the same reference`, row.externalRef, err instanceof Error ? err.message : err);
    await db.supplierOrder.update({ where: { id: row.id }, data: { lastCheckedAt: new Date(), errorMessage: `Waiting to confirm with ${supplier.label} (will retry automatically).` } });
    return false;
  }
}

/** Stores the service's view of a supplier order. Returns true when the status changed. */
async function applyRemote(row: SupplierOrderRow, supplier: SupplierAdapter, remote: RemoteState): Promise<boolean> {
  if (remote.externalRef && remote.externalRef !== row.externalRef) {
    console.error(`[${supplier.id}] reference mismatch, ignoring`, row.externalRef, remote.externalRef);
    return false;
  }
  const status = remote.status;
  const changed = status !== row.status;
  await db.supplierOrder.update({
    where: { id: row.id },
    data: {
      status,
      providerOrderId: remote.providerOrderId ?? row.providerOrderId,
      providerNumber: remote.providerNumber ?? row.providerNumber,
      providerStatus: remote.providerStatus,
      holdReason: remote.holdReason,
      errorCode: remote.errorCode,
      errorMessage: remote.errorMessage,
      playerName: remote.playerName ?? row.playerName,
      transactionNo: remote.transactionNo,
      feeText: remote.feeText,
      costText: remote.costText,
      completedAt: status === "SUCCESS" ? (row.completedAt ?? new Date()) : row.completedAt,
      lastCheckedAt: new Date(),
      raw: remote.raw as Prisma.InputJsonValue,
    },
  });
  if (changed && status === "FAILED") {
    await systemNote(
      row.orderId,
      `Automatic delivery FAILED for ${row.externalRef} (player ${row.playerId}): ${explainFailure(remote.errorCode, remote.errorMessage, supplier.id)} Deliver manually or press Retry.`,
    );
  }
  if (changed && status === "ON_HOLD") await systemNote(row.orderId, supplier.holdNote(row.externalRef, remote.holdReason));
  if (changed && status === "SUCCESS" && row.status === "FAILED") {
    await systemNote(row.orderId, `${supplier.label} now reports ${row.externalRef} as DELIVERED although it was marked failed earlier. Check the order is not delivered twice.`);
  }
  return changed;
}

/** Re-reads one supplier order from its service (or re-sends it if it was never confirmed). */
export async function syncSupplierOrder(id: string): Promise<SupplierOrderRow["status"]> {
  const row = await db.supplierOrder.findUniqueOrThrow({ where: { id } });
  const supplier = getSupplier(row.provider);
  if (!supplier?.configured()) return row.status;
  let changed: boolean;
  if (row.status === "SUBMITTING") {
    changed = await submitSupplierOrder(row);
  } else {
    try {
      changed = await applyRemote(row, supplier, await supplier.fetch(row));
    } catch (err) {
      notePauseIfAuthError(supplier.id, err);
      await db.supplierOrder.update({ where: { id }, data: { lastCheckedAt: new Date() } });
      throw err;
    }
  }
  if (changed) await reconcileOrder(row.orderId);
  return (await db.supplierOrder.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
}

/** Completes the order when every automatic unit is delivered and nothing is left for staff. */
export async function reconcileOrder(orderId: string) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { product: true, package: true } }, supplierOrders: { where: { superseded: false } } },
  });
  const autoItems = order.items.filter(isAutoDeliveryItem);
  const allUnitsDelivered = autoItems.every((item) =>
    Array.from({ length: item.quantity }, (_, i) => i + 1).every((unit) =>
      order.supplierOrders.some((s) => s.orderItemId === item.id && s.unitIndex === unit && s.status === "SUCCESS"),
    ),
  );
  if (!allUnitsDelivered || autoItems.length === 0) return;

  const delivered = order.supplierOrders.filter((s) => s.status === "SUCCESS");
  const names = supplierNames(delivered.map((s) => s.provider));
  if (order.status !== "PROCESSING") {
    if (order.status === "PAID" || order.status === "COMPLETED") return;
    await systemNote(orderId, `${names} delivered this order while it was ${order.status.toLowerCase()}. Check whether a refund or reversal is needed.`);
    return;
  }
  if (autoItems.length !== order.items.length) {
    const msg = "All automatic items are delivered. Deliver the remaining manual items, then mark the order Completed.";
    if (!(await db.orderNote.findFirst({ where: { orderId, body: msg } }))) await systemNote(orderId, msg);
    return;
  }

  const lines = delivered.map((s) => {
    const item = order.items.find((i) => i.id === s.orderItemId);
    return `${item?.packageName ?? s.productCode} → ${s.playerName ? `${s.playerName} (ID ${s.playerId})` : `ID ${s.playerId}`}${s.transactionNo ? `, transaction ${s.transactionNo}` : ""}`;
  });
  const message = `Delivered automatically ✅ ${lines.join("; ")}`.slice(0, 1000);
  try {
    await db.$transaction(async (tx) => {
      await transitionOrder(tx, {
        orderId,
        from: "PROCESSING",
        to: "COMPLETED",
        actorId: null,
        note: message,
        customerVisible: true,
        extra: { completedAt: new Date(), deliveryNote: message },
      });
      await systemNote(orderId, message, "CUSTOMER", tx);
      await audit({ actorId: null, action: "fulfillment.complete", entityType: "Order", entityId: orderId, summary: `${order.orderNumber} delivered automatically by ${names}` }, tx);
    });
  } catch (err) {
    if (err instanceof OrderError) return; // someone changed the order meanwhile
    throw err;
  }
  emit({ type: "order.status_changed", orderId, orderNumber: order.orderNumber, from: "PROCESSING", to: "COMPLETED" });
}

/**
 * Staff: buy a FAILED unit again. Creates a NEW supplier order with a new reference (both services'
 * rule: a new reference only after a definite failure). For failures where the supplier may have been
 * charged, staff must confirm they checked the supplier history first.
 */
export async function retrySupplierOrder(args: { supplierOrderId: string; actorId: string; confirmedNotDelivered: boolean }) {
  const row = await db.supplierOrder.findUniqueOrThrow({ where: { id: args.supplierOrderId }, include: { order: true } });
  const supplier = getSupplier(row.provider);
  if (!supplier?.configured()) throw new OrderError(`${supplier?.label ?? "This supplier"} is not set up on the server.`);
  if (row.superseded) throw new OrderError("This attempt was already retried.");
  if (row.status !== "FAILED") throw new OrderError("Only failed deliveries can be retried.");
  if (row.order.status !== "PROCESSING") throw new OrderError("Retry is only possible while the order is Processing.");
  if (UNSURE_FAILURE_CODES.has(row.errorCode ?? "") && !args.confirmedNotDelivered) {
    throw new OrderError("This failure may have charged your supplier. Check your UniPin / Smile One history, then tick the confirmation box.");
  }
  const attempt = row.attempt + 1;
  if (attempt > 5) throw new OrderError("Too many attempts. Deliver this item manually.");
  const base = row.externalRef.replace(/-r\d+$/, "");
  const fresh = await db.$transaction(async (tx) => {
    const res = await tx.supplierOrder.updateMany({ where: { id: row.id, superseded: false, status: "FAILED" }, data: { superseded: true } });
    if (res.count === 0) throw new OrderError("This attempt was already retried.");
    const created = await tx.supplierOrder.create({
      data: {
        orderId: row.orderId,
        orderItemId: row.orderItemId,
        provider: row.provider,
        unitIndex: row.unitIndex,
        attempt,
        externalRef: `${base}-r${attempt}`,
        productCode: row.productCode,
        playerId: row.playerId,
        zoneId: row.zoneId,
      },
    });
    await audit(
      { actorId: args.actorId, action: "fulfillment.retry", entityType: "Order", entityId: row.orderId, summary: `${row.order.orderNumber}: retried ${row.externalRef} as ${created.externalRef}` },
      tx,
    );
    return created;
  });
  if (await submitSupplierOrder(fresh)) await reconcileOrder(row.orderId);
}

/** Background sync: follows supplier orders that are not finished yet. */
export async function syncActiveSupplierOrders(limit = 15) {
  const providers = Object.values(SUPPLIERS).filter((s) => s.configured() && !isPaused(s.id)).map((s) => s.id);
  if (providers.length === 0) return 0;
  const now = Date.now();
  const rows = await db.supplierOrder.findMany({
    where: {
      superseded: false,
      provider: { in: providers },
      createdAt: { gt: new Date(now - 3 * 24 * 3600_000) },
      OR: [
        { status: { in: ["SUBMITTING", "QUEUED", "PROCESSING"] }, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now - 8_000) } }] },
        { status: "ON_HOLD", OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now - 120_000) } }] },
      ],
    },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true, provider: true },
  });
  for (const r of rows) {
    if (isPaused(r.provider)) continue;
    try {
      await syncSupplierOrder(r.id);
    } catch (err) {
      console.error(`[${r.provider}] sync failed`, r.id, err instanceof Error ? err.message : err);
    }
  }
  return rows.length;
}

export function hasActiveSupplierOrders(rows: { status: string; superseded: boolean }[]) {
  return rows.some((r) => !r.superseded && (ACTIVE as readonly string[]).includes(r.status));
}

/** Re-reads the supplier order a verified webhook points at. 503 asks the service to try again later. */
async function syncFromWebhook(where: Prisma.SupplierOrderWhereInput[], provider: string): Promise<Response> {
  if (where.length === 0) return Response.json({ received: true, ignored: true });
  const row = await db.supplierOrder.findFirst({ where: { provider, OR: where }, select: { id: true } });
  if (!row) return Response.json({ received: true, ignored: true });
  try {
    await syncSupplierOrder(row.id);
  } catch (err) {
    console.error(`[${provider}] webhook processing failed`, row.id, err);
    return Response.json({ error: "retry_later" }, { status: 503 });
  }
  return Response.json({ received: true });
}

/** POST /api/webhooks/botuwa. The body only tells us WHICH order to re-read; its content is never trusted. */
export async function handleBotuwaWebhook(request: Request): Promise<Response> {
  const config = getBotuwaConfig();
  if (!config?.webhookSecret) return Response.json({ error: "not_configured" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 100_000 || !verifyBotuwaSignature(raw, request.headers.get("x-megaknight-signature"), config.webhookSecret)) {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }
  let ref: string | null = null;
  let id: string | null = null;
  try {
    const body = JSON.parse(raw) as { data?: { id?: unknown; external_ref?: unknown } };
    if (typeof body.data?.external_ref === "string") ref = body.data.external_ref;
    if (typeof body.data?.id === "string") id = body.data.id;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  return syncFromWebhook([...(ref ? [{ externalRef: ref }] : []), ...(id ? [{ providerOrderId: id }] : [])], "botuwa");
}

/**
 * POST /api/webhooks/karauti. Verified with the whsec_ signing secret; test payloads are ignored; the
 * body only says WHICH order to re-read, and the order is then read back from Karauti's API.
 * Product-catalogue events (product.updated / product.removed) are acknowledged and ignored.
 */
export async function handleKarautiWebhook(request: Request): Promise<Response> {
  const config = getKarautiConfig();
  if (!config?.webhookSecret) return Response.json({ error: "not_configured" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 100_000 || !verifyKarautiSignature(raw, request.headers.get("x-karauti-signature"), config.webhookSecret)) {
    return Response.json({ error: "invalid_signature" }, { status: 401 });
  }
  let body: { event?: unknown; test?: unknown; data?: { order_id?: unknown; trx_id?: unknown; test?: unknown } };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  if (body.test === true || body.data?.test === true) return Response.json({ received: true, ignored: "test" });
  if (body.event !== "order.updated") return Response.json({ received: true, ignored: true });
  const ref = typeof body.data?.order_id === "string" ? body.data.order_id : null;
  const trx = typeof body.data?.trx_id === "string" ? body.data.trx_id : null;
  return syncFromWebhook([...(ref ? [{ externalRef: ref }] : []), ...(trx ? [{ providerOrderId: trx }] : [])], KARAUTI_PROVIDER_ID);
}
