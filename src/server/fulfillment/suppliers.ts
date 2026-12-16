import "server-only";
import type { Prisma, SupplierOrderStatus } from "@/generated/prisma/client";
import { BOTUWA_PROVIDER_ID, createBotuwaOrder, getBotuwaConfig, getBotuwaOrder, type BotuwaOrder } from "./botuwa";
import { createKarautiOrder, getKarautiConfig, getKarautiOrder, KARAUTI_PROVIDER_ID, KarautiError, type KarautiOrder } from "./karauti";

/**
 * The top-up automation services a product can be delivered through. Each one turns its own API into
 * the same `RemoteState`, so auto-delivery.ts has one set of money-safety rules for all of them.
 */

type SupplierOrderRow = Prisma.SupplierOrderGetPayload<object>;

export type RemoteState = {
  status: SupplierOrderStatus;
  providerStatus: string;
  providerOrderId: string | null;
  providerNumber: string | null;
  holdReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  playerName: string | null;
  transactionNo: string | null;
  feeText: string | null;
  costText: string | null;
  /** Our reference as the service echoes it (checked against the row). */
  externalRef: string | null;
  raw: Record<string, unknown>;
};

export type SupplierAdapter = {
  id: string;
  label: string;
  /** .env names, for "not set up" messages */
  envNames: string;
  configured(): boolean;
  /** The package's product code as this service expects it, or null when it is not a valid code. */
  normalizeCode(code: string | null | undefined): string | null;
  /** Places the order (or, with the same reference, gets the existing one back). Throws SupplierApiError. */
  submit(row: SupplierOrderRow): Promise<RemoteState>;
  /** Reads the order's current state. Throws SupplierApiError. */
  fetch(row: SupplierOrderRow): Promise<RemoteState>;
  /** Staff note for an order that is ON_HOLD. */
  holdNote(ref: string, holdReason: string | null): string;
  /** Plain-language help for a failure code. */
  help: Record<string, string>;
};

// ─── Botuwa ───────────────────────────────────────────────────────────────

function fromBotuwa(remote: BotuwaOrder): RemoteState {
  const status: SupplierOrderStatus =
    remote.status === "queued" ? "QUEUED" : remote.status === "processing" ? "PROCESSING" : remote.status === "awaiting_confirmation" ? "ON_HOLD" : remote.status === "success" ? "SUCCESS" : "FAILED";
  return {
    status,
    providerStatus: remote.status,
    providerOrderId: remote.id,
    providerNumber: remote.number,
    holdReason: remote.holdReason,
    errorCode: remote.error?.code ?? (remote.status === "insufficient_balance" ? "INSUFFICIENT_SUPPLIER_BALANCE" : status === "FAILED" ? remote.status.toUpperCase() : null),
    errorMessage: remote.error?.message ?? null,
    playerName: remote.playerName,
    transactionNo: remote.transactionNo,
    feeText: remote.fee,
    costText: remote.cost ? `${remote.cost} ${remote.costCurrency ?? ""}`.trim() : null,
    externalRef: remote.externalRef,
    raw: remote.raw,
  };
}

const botuwa: SupplierAdapter = {
  id: BOTUWA_PROVIDER_ID,
  label: "Botuwa",
  envNames: "BOTUWA_API_KEY",
  configured: () => !!getBotuwaConfig(),
  normalizeCode(code) {
    const c = code?.trim().toUpperCase() ?? "";
    return /^[A-Z0-9_-]{2,40}$/.test(c) ? c : null;
  },
  async submit(row) {
    return fromBotuwa(await createBotuwaOrder(getBotuwaConfig()!, { productCode: row.productCode, playerId: row.playerId, zoneId: row.zoneId, externalRef: row.externalRef }));
  },
  async fetch(row) {
    return fromBotuwa(await getBotuwaOrder(getBotuwaConfig()!, row.providerOrderId ?? row.externalRef));
  },
  holdNote: (ref, reason) => `Automatic delivery is ON HOLD in Botuwa for ${ref}${reason ? ` (${reason})` : ""}. Open the Botuwa console to continue it — do not buy it again until you have checked.`,
  help: {
    INVALID_PLAYER: "The game did not accept this player ID.",
    INVALID_PLAYER_ID: "The player ID / zone ID format is not valid for this game.",
    INSUFFICIENT_SUPPLIER_BALANCE: "Your UniPin / Smile One wallet is too low. Top it up, then press Retry.",
    INSUFFICIENT_FUNDS: "Your Botuwa balance is too low for the fee. Add funds in Botuwa, then press Retry.",
    WRONG_PIN: "UniPin wallet PIN is wrong: fix the connection in Botuwa.",
    WRONG_CREDENTIALS: "Supplier login is wrong: fix the connection in Botuwa.",
    SESSION_EXPIRED: "The supplier login expired: reconnect it in Botuwa.",
    DENOMINATION_UNAVAILABLE: "The supplier does not have this item right now.",
    NO_SUPPLIER_CONNECTION: "No supplier account is connected in Botuwa.",
    PRODUCT_NOT_FOUND: "The Botuwa product code on this package is wrong.",
    PRODUCT_DISABLED: "This product is turned off in your Botuwa account.",
    KILL_SWITCH: "Ordering is paused in Botuwa (kill switch).",
    LIMIT_PER_ORDER: "Above the per-order spending limit set in Botuwa.",
    LIMIT_DAILY: "Botuwa's daily spending limit is reached.",
    TIMEOUT: "The supplier did not answer. Check your supplier history BEFORE retrying.",
    RESULT_UNKNOWN: "The result is unknown. Check your supplier history BEFORE retrying.",
  },
};

// ─── Karauti ──────────────────────────────────────────────────────────────

/** Karauti status → ours. 24 ("checking") is NOT a failure: it may already be delivered. */
const KARAUTI_STATUS: Record<number, [SupplierOrderStatus, string]> = {
  0: ["PROCESSING", "processing"],
  1: ["SUCCESS", "success"],
  2: ["FAILED", "failed (nothing bought)"],
  11: ["FAILED", "failed (customer input)"],
  23: ["FAILED", "failed (supplier account)"],
  24: ["ON_HOLD", "checking"],
};

function fromKarauti(remote: KarautiOrder): RemoteState {
  const [status, label] = KARAUTI_STATUS[remote.status] ?? ["PROCESSING", "processing"];
  return {
    status,
    providerStatus: `${remote.status} ${label}`,
    providerOrderId: remote.trxId,
    providerNumber: remote.trxId,
    holdReason: status === "ON_HOLD" ? remote.message : null,
    errorCode: status === "FAILED" ? (remote.failureCode ?? `STATUS_${remote.status}`) : null,
    errorMessage: status === "FAILED" ? remote.message : null,
    playerName: remote.nickname,
    transactionNo: remote.sn,
    feeText: remote.fee,
    costText: null,
    externalRef: remote.orderId,
    raw: remote.raw,
  };
}

const karauti: SupplierAdapter = {
  id: KARAUTI_PROVIDER_ID,
  label: "Karauti",
  envNames: "KARAUTI_MERCHANT_ID and KARAUTI_SECRET_KEY",
  configured: () => !!getKarautiConfig(),
  normalizeCode(code) {
    const c = code?.trim() ?? "";
    return /^[A-Za-z0-9._-]{2,64}$/.test(c) ? c : null;
  },
  async submit(row) {
    const config = getKarautiConfig()!;
    try {
      return fromKarauti(await createKarautiOrder(config, { sku: row.productCode, userId: row.playerId, serverId: row.zoneId, orderId: row.externalRef }));
    } catch (err) {
      // A refusal of a RE-SENT request says nothing about an earlier send, which may have gone through
      // (also after a crash mid-request). Look the order up: only "not found" proves nothing was ordered.
      // Not on a 401: the lookup would be refused too, and repeated 401s lock the shop out for 5 minutes.
      if (err instanceof KarautiError && !err.retryable && err.code !== "UNAUTHENTICATED") {
        try {
          return fromKarauti(await getKarautiOrder(config, row.externalRef));
        } catch (lookupErr) {
          if (lookupErr instanceof KarautiError && lookupErr.code === "NOT_FOUND") throw err;
          throw new KarautiError("Could not confirm the earlier request with Karauti.", 503, "UNCONFIRMED", true);
        }
      }
      throw err;
    }
  },
  async fetch(row) {
    return fromKarauti(await getKarautiOrder(getKarautiConfig()!, row.externalRef));
  },
  holdNote: (ref, reason) =>
    `Karauti is confirming with the supplier whether ${ref} went through${reason ? ` (${reason})` : ""}. It may already be delivered: do NOT buy it again or refund yet — it updates by itself.`,
  help: {
    RETRYABLE: "The order did not go through and nothing was bought. Press Retry.",
    PROVIDER_NOT_CHARGED: "The order did not go through and nothing was taken from your supplier wallet. Press Retry.",
    PROVIDER_DOWN: "The supplier was unreachable. Nothing was bought. Press Retry a little later.",
    PLATFORM_ERROR: "Something broke at Karauti. Nothing was bought. Press Retry.",
    INVALID_TARGET: "That player ID (or server) is not valid for this item. Ask the customer for the correct ID, or refund.",
    TARGET_INELIGIBLE: "This player cannot receive this item (the game decides per account). Refund the customer or offer another item.",
    PURCHASE_LIMIT_REACHED: "This player has reached the purchase limit for this item. Refund, or retry after the limit resets.",
    SKU_UNAVAILABLE: "The supplier is not selling this item right now.",
    MERCHANT_WALLET_INSUFFICIENT: "Your supplier wallet (UniPin / Smile.one) is too low. Top it up, then press Retry.",
    CONNECTION_LOGIN_FAILED: "The supplier rejected your login. Update the connection in Karauti, then press Retry.",
    CONNECTION_2FA_FAILED: "The supplier rejected your security PIN. Update the connection in Karauti, then press Retry.",
    CONNECTION_OTP_REQUIRED: "UniPin sent a one-time code to your email. Enter it on the connection page in Karauti, then press Retry.",
    CONNECTION_BLOCKED: "Your supplier account cannot buy this item (wrong region).",
    INVALID_SKU: "The Karauti product code on this package is wrong.",
    NO_CONNECTION: "No working supplier account is connected in Karauti for this item.",
    INSUFFICIENT_BALANCE: "Your Karauti balance is too low for the fee. Add balance in Karauti, then press Retry.",
    UNAUTHENTICATED: "Karauti rejected the API key. Check KARAUTI_MERCHANT_ID and KARAUTI_SECRET_KEY in .env.",
    INVALID_REQUEST: "Karauti said a field is missing or wrong (often the player ID or server).",
  },
};

export const SUPPLIERS: Record<string, SupplierAdapter> = { [botuwa.id]: botuwa, [karauti.id]: karauti };

export function getSupplier(id: string | null | undefined): SupplierAdapter | null {
  return (id && SUPPLIERS[id]) || null;
}

export function supplierLabel(id: string | null | undefined) {
  return getSupplier(id)?.label ?? "the supplier";
}

/** Plain-language reason for a failed delivery. */
export function explainFailure(code: string | null, message: string | null, provider?: string | null) {
  const help = provider ? getSupplier(provider)?.help : { ...karauti.help, ...botuwa.help };
  return (code && help?.[code]) || message || "Not delivered.";
}
