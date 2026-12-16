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

/** Product → how it is delivered (manual, or automatic via Botuwa / Karauti) and whether the player name is checked. */
export async function saveProductDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PRODUCTS_MANAGE, async (user) => {
    const productId = str(fd, "productId");
    const mode = str(fd, "mode");
    const nameCheck = str(fd, "nameCheck");
    if (!productId) throw new AdminError("Missing product.");
    const supplier = mode === "manual" ? null : getSupplier(mode);
    if (mode !== "manual" && !supplier) throw new AdminError("Choose a delivery mode.");
    if (nameCheck && !NAME_CHECK_OPTIONS.some(([v]) => v === nameCheck)) throw new AdminError("Unknown name check.");
    const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { packages: true } });
    if (supplier) {
      // Each package goes to its own service when one is chosen on it, otherwise to this one.
      const missing = product.packages.filter((p) => p.isActive && !(getSupplier(p.supplierProvider) ?? supplier).normalizeCode(p.supplierProductCode));
      if (missing.length) {
        throw new AdminError(
          `Add a valid product code to every active package first (missing or invalid: ${missing.map((p) => `${p.name} → ${(getSupplier(p.supplierProvider) ?? supplier).label}`).join(", ")}).`,
        );
      }
    }
    await db.product.update({
      where: { id: productId },
      data: {
        fulfillmentMode: supplier ? "AUTOMATIC" : "MANUAL",
        fulfillmentProvider: supplier ? supplier.id : "manual",
        nameCheck: nameCheck || null,
      },
    });
    await audit({
      actorId: user.id,
      action: "product.delivery",
      entityType: "Product",
      entityId: productId,
      summary: `${product.name}: delivery ${supplier ? `automatic (${supplier.label})` : "manual"}, name check ${nameCheck || "off"}`,
    });
    if (!supplier) return "Saved. This product is delivered manually.";
    return supplier.configured()
      ? `Saved. New paid orders for this product are now delivered automatically through ${supplier.label}.`
      : `Saved. ${supplier.label} is not set up on the server yet (${supplier.envNames}), so orders stay with staff until it is.`;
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
