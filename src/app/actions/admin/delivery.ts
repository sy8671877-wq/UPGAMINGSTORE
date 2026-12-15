"use server";
import { adminAction, AdminError, bool, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { retrySupplierOrder, startAutoDelivery, switchOrderToAutoDelivery, syncSupplierOrder } from "@/server/fulfillment/auto-delivery";
import { OrderError } from "@/server/orders/service";
import { BOTUWA_PROVIDER_ID, BotuwaError, NAME_CHECK_OPTIONS } from "@/server/fulfillment/botuwa";
import type { FormState } from "@/lib/validation";

const botuwaMessage = (err: unknown) => {
  if (err instanceof BotuwaError) throw new AdminError(`Botuwa: ${err.message}`);
  throw err;
};

/** Product → how it is delivered (manual or automatic via Botuwa) and whether the player name is checked. */
export async function saveProductDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PRODUCTS_MANAGE, async (user) => {
    const productId = str(fd, "productId");
    const mode = str(fd, "mode");
    const nameCheck = str(fd, "nameCheck");
    if (!productId) throw new AdminError("Missing product.");
    if (mode !== "manual" && mode !== "botuwa") throw new AdminError("Choose a delivery mode.");
    if (nameCheck && !NAME_CHECK_OPTIONS.some(([v]) => v === nameCheck)) throw new AdminError("Unknown name check.");
    const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { packages: true } });
    if (mode === "botuwa") {
      const missing = product.packages.filter((p) => p.isActive && !p.supplierProductCode?.trim());
      if (missing.length) {
        throw new AdminError(`Add a Botuwa product code to every active package first (missing: ${missing.map((p) => p.name).join(", ")}).`);
      }
    }
    await db.product.update({
      where: { id: productId },
      data: {
        fulfillmentMode: mode === "botuwa" ? "AUTOMATIC" : "MANUAL",
        fulfillmentProvider: mode === "botuwa" ? BOTUWA_PROVIDER_ID : "manual",
        nameCheck: nameCheck || null,
      },
    });
    await audit({
      actorId: user.id,
      action: "product.delivery",
      entityType: "Product",
      entityId: productId,
      summary: `${product.name}: delivery ${mode === "botuwa" ? "automatic (Botuwa)" : "manual"}, name check ${nameCheck || "off"}`,
    });
    return mode === "botuwa" ? "Saved. New paid orders for this product are now delivered automatically." : "Saved. This product is delivered manually.";
  });
}

export async function sendAutoDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const orderId = str(fd, "orderId");
    if (!orderId) throw new AdminError("Missing order.");
    const res = await startAutoDelivery(orderId, { actorId: user.id }).catch(botuwaMessage);
    if (res.sent === 0 && res.problems.length) throw new AdminError(res.problems.join(" "));
    if (res.sent === 0) return "Nothing to send: every automatic item was already sent.";
    return `Sent ${res.sent} top-up(s) to Botuwa.${res.problems.length ? ` Not sent: ${res.problems.join(" ")}` : ""}`;
  });
}

/** A paid order placed while its product was still manual: deliver it through Botuwa instead of by hand. */
export async function switchOrderToAutoDeliveryAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async (user) => {
    const orderId = str(fd, "orderId");
    if (!orderId) throw new AdminError("Missing order.");
    const res = await switchOrderToAutoDelivery(orderId, user.id).catch((err) => {
      if (err instanceof OrderError) throw new AdminError(err.message);
      return botuwaMessage(err);
    });
    if (res.sent === 0 && res.problems.length) throw new AdminError(`Switched to automatic, but not sent: ${res.problems.join(" ")}`);
    return `Sent ${res.sent} top-up(s) to Botuwa.${res.problems.length ? ` Not sent: ${res.problems.join(" ")}` : ""}`;
  });
}

export async function recheckSupplierOrderAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.ORDERS_MANAGE, async () => {
    const id = str(fd, "supplierOrderId");
    if (!id) throw new AdminError("Missing delivery.");
    const status = await syncSupplierOrder(id).catch(botuwaMessage);
    const messages: Record<string, string> = {
      SUBMITTING: "Still waiting for Botuwa to confirm the order. It is re-sent automatically.",
      QUEUED: "Queued at Botuwa.",
      PROCESSING: "Botuwa is delivering it now.",
      ON_HOLD: "On hold in Botuwa: open the Botuwa console to continue it.",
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
    await retrySupplierOrder({ supplierOrderId: id, actorId: user.id, confirmedNotDelivered: bool(fd, "confirmNotDelivered") }).catch(botuwaMessage);
    return "Sent again to Botuwa.";
  });
}
