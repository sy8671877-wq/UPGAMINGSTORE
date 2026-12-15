"use server";
import { adminAction, AdminError, bool, file, optStr, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { storeUploadedImage } from "@/server/storage/images";
import { storage } from "@/server/storage";
import { getPaymentProvider } from "@/server/payments/provider";
import { resolveGatewayReview, syncGatewayPayment } from "@/server/payments/gateway";
import { ApiNepalError } from "@/server/payments/apinepal";
import { slugify } from "@/lib/utils";
import type { FormState } from "@/lib/validation";

export async function savePaymentMethodAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.SETTINGS_MANAGE, async (user) => {
    const id = str(fd, "id");
    const name = str(fd, "name");
    if (!name) throw new AdminError("Name is required.");
    const data = {
      name: name.slice(0, 60),
      accountName: optStr(fd, "accountName")?.slice(0, 100) ?? null,
      accountId: optStr(fd, "accountId")?.slice(0, 100) ?? null,
      instructions: optStr(fd, "instructions")?.slice(0, 500) ?? null,
      isActive: bool(fd, "isActive"),
      sortOrder: Number(str(fd, "sortOrder")) || 0,
    };
    const qr = file(fd, "qr");
    let qrImageKey: string | undefined;
    if (qr) qrImageKey = (await storeUploadedImage(qr, { visibility: "public", folder: "payment-qr", maxWidth: 1200, format: "webp" })).key;

    if (id) {
      const before = await db.paymentMethod.findUniqueOrThrow({ where: { id } });
      await db.paymentMethod.update({ where: { id }, data: { ...data, ...(qrImageKey ? { qrImageKey } : {}) } });
      if (qrImageKey && before.qrImageKey) await storage.delete(before.qrImageKey);
      await audit({ actorId: user.id, action: "payment_method.update", entityType: "PaymentMethod", entityId: id, summary: `Updated payment method ${data.name}${qrImageKey ? " (new QR uploaded)" : ""}` });
    } else {
      const provider = str(fd, "provider") || "manual_qr";
      if (!getPaymentProvider(provider) || provider === "wallet") throw new AdminError("Unknown payment provider.");
      const code = slugify(str(fd, "code") || name).replace(/-/g, "_");
      const created = await db.paymentMethod.create({ data: { ...data, code, provider, isManual: true, qrImageKey: qrImageKey ?? null } });
      await audit({ actorId: user.id, action: "payment_method.create", entityType: "PaymentMethod", entityId: created.id, summary: `Created payment method ${data.name}` });
    }
    return "Payment method saved.";
  });
}

/** Staff: ask APINepal again for the status of an online payment (e.g. customer says they paid). */
export async function recheckGatewayPaymentAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PAYMENTS_VERIFY, async () => {
    const id = str(fd, "gatewayPaymentId");
    if (!id) throw new AdminError("Missing payment.");
    let result: Awaited<ReturnType<typeof syncGatewayPayment>>;
    try {
      result = await syncGatewayPayment(id);
    } catch (err) {
      if (err instanceof ApiNepalError) throw new AdminError(`APINepal: ${err.message}`);
      throw err;
    }
    const messages: Record<typeof result, string> = {
      paid: "Payment confirmed — the order is now Paid.",
      pending: "APINepal still shows this payment as pending (not paid yet).",
      failed: "APINepal reports this payment as failed or expired.",
      already_processed: "This payment was already processed.",
      needs_review: "Payment received but flagged for review — see the order notes.",
    };
    return messages[result];
  });
}

/** Staff: mark a flagged online payment as handled after refunding or applying it manually. */
export async function resolveGatewayReviewAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.PAYMENTS_VERIFY, async (user) => {
    const id = str(fd, "gatewayPaymentId");
    const note = str(fd, "note");
    if (!id) throw new AdminError("Missing payment.");
    if (note.length < 3) throw new AdminError("Describe what you did (e.g. refunded via APINepal, ref …).");
    await resolveGatewayReview({ gatewayPaymentId: id, actorId: user.id, note: note.slice(0, 500) });
    return "Marked as handled.";
  });
}
