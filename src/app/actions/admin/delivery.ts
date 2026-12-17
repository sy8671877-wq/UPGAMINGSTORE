"use server";
import { adminAction, AdminError, bool, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { retrySupplierOrder, startAutoDelivery, switchOrderToAutoDelivery, syncSupplierOrder } from "@/server/fulfillment/auto-delivery";
import { OrderError } from "@/server/orders/service";
import { NAME_CHECK_OPTIONS } from "@/server/fulfillment/botuwa";
import { SupplierApiError } from "@/server/fulfillment/supplier-error";
import { getSupplier, supplierLabel } from "@/server/fulfillment/suppliers";
import { KarautiError } from "@/server/fulfillment/karauti";
import type { FormState } from "@/lib/validation";

const supplierMessage = (err: unknown) => {
  if (err instanceof SupplierApiError) throw new AdminError(`${err instanceof KarautiError ? "Karauti" : "Botuwa"}: ${err.message}`);
  if (err instanceof OrderError) throw new AdminError(err.message);
  throw err;
};

/** "Botuwa" / "Karauti" / both, for the services this order's automatic items use. */
async function orderSupplierNames(orderId: string) {
  const rows = await db.supplierOrder.findMany({ where: { orderId }, select: { provider: true }, distinct: ["provider"] });
  return rows.length ? rows.map((r) => supplierLabel(r.provider)).join(" and ") : "the supplier";
}

/**
 * Product → manual, or automatic. With automatic, every package is sent to the API (Botuwa / Karauti)
 * chosen on that package, so each active package must have one plus a valid product code for it.
 */
export async function saveProductDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PRODUCTS_MANAGE, async (user) => {
    const productId = str(fd, "productId");
    const mode = str(fd, "mode");
    const nameCheck = str(fd, "nameCheck");
    if (!productId) throw new AdminError("Missing product.");
    if (mode !== "manual" && mode !== "automatic") throw new AdminError("Choose a delivery mode.");
    if (nameCheck && !NAME_CHECK_OPTIONS.some(([v]) => v === nameCheck)) throw new AdminError("Unknown name check.");
    const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { packages: { orderBy: { sortOrder: "asc" } } } });
    const active = product.packages.filter((p) => p.isActive);
    let services: ReturnType<typeof getSupplier>[] = [];
    if (mode === "automatic") {
      if (active.length === 0) throw new AdminError("Add an active package first.");
      const noApi = active.filter((p) => !getSupplier(p.supplierProvider));
      if (noApi.length) throw new AdminError(`Choose the API (Botuwa or Karauti) on every active package first (missing: ${noApi.map((p) => p.name).join(", ")}).`);
      const missing = active.filter((p) => !getSupplier(p.supplierProvider)!.normalizeCode(p.supplierProductCode));
      if (missing.length) {
        throw new AdminError(
          `Add a valid product code to every active package first (missing or invalid: ${missing.map((p) => `${p.name} → ${getSupplier(p.supplierProvider)!.label}`).join(", ")}).`,
        );
      }
      services = [...new Map(active.map((p) => [p.supplierProvider, getSupplier(p.supplierProvider)!])).values()];
    }
    const auto = mode === "automatic";
    await db.product.update({
      where: { id: productId },
      data: {
        fulfillmentMode: auto ? "AUTOMATIC" : "MANUAL",
        // Routing is per package; this only records that the product is on a supplier API.
        fulfillmentProvider: auto ? services[0]!.id : "manual",
        nameCheck: nameCheck || null,
      },
    });
    await audit({
      actorId: user.id,
      action: "product.delivery",
      entityType: "Product",
      entityId: productId,
      summary: `${product.name}: delivery ${auto ? `automatic (per package: ${services.map((x) => x!.label).join(", ")})` : "manual"}, name check ${nameCheck || "off"}`,
    });
    if (!auto) return "Saved. This product is delivered manually.";
    const notReady = services.filter((x) => !x!.configured());
    const names = services.map((x) => x!.label).join(" and ");
    return notReady.length
      ? `Saved. ${notReady.map((x) => `${x!.label} is not set up on the server yet (${x!.envNames})`).join("; ")}, so those packages stay with staff until it is.`
      : `Saved. New paid orders for this product are now topped up automatically, each package through its own API (${names}).`;
  });
}

export async function sendAutoDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const orderId = str(fd, "orderId");
    if (!orderId) throw new AdminError("Missing order.");
    const res = await startAutoDelivery(orderId, { actorId: user.id }).catch(supplierMessage);
    if (res.sent === 0 && res.problems.length) throw new AdminError(res.problems.join(" "));
    if (res.sent === 0) return "Nothing to send: every automatic item was already sent.";
    return `Sent ${res.sent} top-up(s) to ${await orderSupplierNames(orderId)}.${res.problems.length ? ` Not sent: ${res.problems.join(" ")}` : ""}`;
  });
}

/** A paid order placed while its product was still manual: deliver it automatically instead of by hand. */
export async function switchOrderToAutoDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const orderId = str(fd, "orderId");
    if (!orderId) throw new AdminError("Missing order.");
    const res = await switchOrderToAutoDelivery(orderId, user.id).catch(supplierMessage);
    if (res.sent === 0 && res.problems.length) throw new AdminError(`Switched to automatic, but not sent: ${res.problems.join(" ")}`);
    return `Sent ${res.sent} top-up(s) to ${await orderSupplierNames(orderId)}.${res.problems.length ? ` Not sent: ${res.problems.join(" ")}` : ""}`;
  });
}

export async function recheckSupplierOrderAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async () => {
    const id = str(fd, "supplierOrderId");
    if (!id) throw new AdminError("Missing delivery.");
    const row = await db.supplierOrder.findUnique({ where: { id }, select: { provider: true } });
    if (!row) throw new AdminError("Delivery not found.");
    const name = supplierLabel(row.provider);
    const status = await syncSupplierOrder(id).catch(supplierMessage);
    const messages: Record<string, string> = {
      SUBMITTING: `Still waiting for ${name} to confirm the order. It is re-sent automatically.`,
      QUEUED: `Queued at ${name}.`,
      PROCESSING: `${name} is delivering it now.`,
      ON_HOLD: row.provider === "karauti" ? "Karauti is still confirming with the supplier. Do not buy it again; it updates by itself." : "On hold in Botuwa: open the Botuwa console to continue it.",
      SUCCESS: "Delivered.",
      FAILED: "Not delivered — see the reason in the order.",
    };
    return messages[status] ?? status;
  });
}

export async function retrySupplierOrderAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const id = str(fd, "supplierOrderId");
    if (!id) throw new AdminError("Missing delivery.");
    const row = await db.supplierOrder.findUnique({ where: { id }, select: { provider: true } });
    if (!row) throw new AdminError("Delivery not found.");
    await retrySupplierOrder({ supplierOrderId: id, actorId: user.id, confirmedNotDelivered: bool(fd, "confirmNotDelivered") }).catch(supplierMessage);
    return `Sent again to ${supplierLabel(row.provider)}.`;
  });
}
