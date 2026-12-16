import "server-only";
import { verifyTimestampedSignature } from "../security/webhook-signature";
import { SupplierApiError } from "./supplier-error";

/**
 * Botuwa API client (https://botuwa.com/docs) — automatic game top-ups placed on the shop's OWN
 * UniPin / Smile One supplier account.
 *
 * Secrets come only from environment variables, never the database or the browser:
 *   BOTUWA_API_KEY         mk_live_…   (Authorization: Bearer …)
 *   BOTUWA_WEBHOOK_SECRET  whsec_…     (verifies X-Megaknight-Signature)
 *   BOTUWA_BASE_URL        optional, default https://botuwa.com/api/v1
 *
 * Money safety rules from Botuwa's docs that this module follows:
 *  - every order is created with an Idempotency-Key (= our external_ref), so a retry of the SAME
 *    request can never buy twice;
 *  - a timeout or 5xx means "unknown", not "failed": callers must re-send with the same key or read
 *    the order, never create a new one.
 */

export const BOTUWA_PROVIDER_ID = "botuwa";

export type BotuwaStatus = "queued" | "processing" | "awaiting_confirmation" | "insufficient_balance" | "success" | "failed" | "cancelled";

export type BotuwaOrder = {
  id: string;
  number: string | null;
  status: BotuwaStatus;
  holdReason: string | null;
  productCode: string | null;
  playerId: string;
  playerName: string | null;
  externalRef: string | null;
  fee: string | null;
  cost: string | null;
  costCurrency: string | null;
  transactionNo: string | null;
  error: { code: string; message: string } | null;
  raw: Record<string, unknown>;
};

export type BotuwaProduct = {
  code: string;
  name: string;
  game: string;
  gameSlug: string;
  idLabel: string | null;
  nameCheck: boolean;
  supplier: string;
  supplierAvailable: boolean;
  cost: string;
  costCurrency: string;
  fee: string;
  feeNow: string;
  region: string | null;
  enabled: boolean;
};

export class BotuwaError extends SupplierApiError {
  constructor(message: string, status: number, code: string, /** true when the outcome is unknown and the SAME request may be repeated */ retryable: boolean) {
    super(message, status, code, retryable);
    this.name = "BotuwaError";
  }
}

export type BotuwaConfig = { apiKey: string; webhookSecret: string | null; baseUrl: string };

export function getBotuwaConfig(): BotuwaConfig | null {
  const apiKey = process.env.BOTUWA_API_KEY?.trim();
  if (!apiKey || !/^mk_(live|test)_\S+$/.test(apiKey)) return null;
  return {
    apiKey,
    webhookSecret: process.env.BOTUWA_WEBHOOK_SECRET?.trim() || null,
    baseUrl: (process.env.BOTUWA_BASE_URL?.trim() || "https://botuwa.com/api/v1").replace(/\/$/, ""),
  };
}

/** Human-readable setup problems, for the admin page. Never returns the key itself. */
export function describeBotuwaSetup() {
  const key = process.env.BOTUWA_API_KEY?.trim() ?? "";
  const problems: string[] = [];
  if (!key) problems.push("BOTUWA_API_KEY is not set in the server's .env file.");
  else if (!/^mk_(live|test)_\S+$/.test(key)) problems.push("BOTUWA_API_KEY must be a Botuwa secret key starting with mk_live_.");
  return { configured: problems.length === 0, problems, webhookSecretSet: !!process.env.BOTUWA_WEBHOOK_SECRET?.trim() };
}

const STATUSES: BotuwaStatus[] = ["queued", "processing", "awaiting_confirmation", "insufficient_balance", "success", "failed", "cancelled"];
const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : null);

export function parseBotuwaOrder(data: unknown): BotuwaOrder {
  if (!data || typeof data !== "object") throw new BotuwaError("Empty response from Botuwa.", 502, "BAD_RESPONSE", true);
  const d = data as Record<string, unknown>;
  const id = str(d.id);
  if (!id) throw new BotuwaError("Botuwa response has no order id.", 502, "BAD_RESPONSE", true);
  const status = STATUSES.includes(d.status as BotuwaStatus) ? (d.status as BotuwaStatus) : "processing";
  const product = d.product && typeof d.product === "object" ? (d.product as Record<string, unknown>) : {};
  const err = d.error && typeof d.error === "object" ? (d.error as Record<string, unknown>) : null;
  return {
    id,
    number: str(d.number),
    status,
    holdReason: str(d.hold_reason),
    productCode: str(product.code),
    playerId: str(d.player_id) ?? "",
    playerName: str(d.player_name),
    externalRef: str(d.external_ref),
    fee: str(d.fee),
    cost: str(d.cost),
    costCurrency: str(d.cost_currency),
    transactionNo: str(d.transaction_no) ?? str(d.reference) ?? str(d.serial),
    error: err ? { code: str(err.code) ?? "ERROR", message: str(err.message) ?? "Not delivered." } : null,
    raw: d,
  };
}

async function call(config: BotuwaConfig, path: string, init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string }): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new BotuwaError(`Could not reach Botuwa (${(err as Error).name}).`, 503, "NETWORK", true);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string } } | null)?.error;
    const retryable = res.status >= 500 || res.status === 429;
    throw new BotuwaError(e?.message ?? `Botuwa error (${res.status}).`, res.status, e?.code ?? `HTTP_${res.status}`, retryable);
  }
  return json;
}

export async function createBotuwaOrder(
  config: BotuwaConfig,
  input: { productCode: string; playerId: string; zoneId: string | null; externalRef: string },
): Promise<BotuwaOrder> {
  return parseBotuwaOrder(
    await call(config, "/orders", {
      method: "POST",
      idempotencyKey: input.externalRef,
      body: {
        product_code: input.productCode,
        player_id: input.playerId,
        ...(input.zoneId ? { zone_id: input.zoneId } : {}),
        external_ref: input.externalRef,
      },
    }),
  );
}

/** Looks an order up by Botuwa id, number (MK…) or our external_ref. */
export async function getBotuwaOrder(config: BotuwaConfig, ref: string): Promise<BotuwaOrder> {
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(ref)) throw new BotuwaError("Invalid order reference.", 400, "INVALID_REF", false);
  return parseBotuwaOrder(await call(config, `/orders/${encodeURIComponent(ref)}`, { method: "GET" }));
}

/** "botuwa:game:free-fire" / "botuwa:product:mlbb" → request body for POST /nickname. */
export function parseNameCheck(spec: string | null | undefined): { kind: "game" | "product"; key: string } | null {
  const m = spec?.match(/^botuwa:(game|product):([a-z0-9_-]{1,40})$/);
  return m ? { kind: m[1] as "game" | "product", key: m[2]! } : null;
}

export const NAME_CHECK_OPTIONS: [string, string][] = [
  ["", "Off"],
  ["botuwa:game:free-fire", "Free Fire (Player ID)"],
  ["botuwa:product:mlbb", "Mobile Legends (User ID + Zone ID)"],
];

export async function lookupBotuwaPlayerName(
  config: BotuwaConfig,
  spec: { kind: "game" | "product"; key: string },
  playerId: string,
  zoneId: string | null,
): Promise<{ ok: true; playerName: string } | { ok: false; error: string }> {
  const body =
    spec.kind === "game"
      ? { game: spec.key, player_id: playerId, ...(zoneId ? { server_id: zoneId } : {}) }
      : { product: spec.key, user_id: playerId, ...(zoneId ? { server_id: zoneId } : {}) };
  const json = (await call(config, "/nickname", { method: "POST", body })) as { ok?: boolean; player_name?: string | null; error?: string };
  if (json?.ok && json.player_name) return { ok: true, playerName: String(json.player_name).slice(0, 80) };
  return { ok: false, error: typeof json?.error === "string" ? json.error.slice(0, 160) : "Player not found." };
}

let productCache: { at: number; products: BotuwaProduct[] } | null = null;

export async function listBotuwaProducts(config: BotuwaConfig, { fresh = false } = {}): Promise<BotuwaProduct[]> {
  if (!fresh && productCache && Date.now() - productCache.at < 5 * 60_000) return productCache.products;
  const json = (await call(config, "/products", { method: "GET" })) as { data?: Record<string, unknown>[] };
  const products = (json?.data ?? []).map((p) => {
    const game = p.game && typeof p.game === "object" ? (p.game as Record<string, unknown>) : {};
    return {
      code: str(p.code) ?? "",
      name: str(p.name) ?? "",
      game: str(game.name) ?? "",
      gameSlug: str(game.slug) ?? "",
      idLabel: str(game.id_label),
      nameCheck: game.name_check === true,
      supplier: str(p.supplier) ?? "",
      supplierAvailable: p.supplier_available !== false,
      cost: str(p.cost) ?? "",
      costCurrency: str(p.cost_currency) ?? "",
      fee: str(p.fee) ?? "",
      feeNow: str(p.fee_now) ?? str(p.fee) ?? "",
      region: str(p.region),
      enabled: p.enabled !== false,
    };
  });
  productCache = { at: Date.now(), products };
  return products;
}

export async function getBotuwaBalance(config: BotuwaConfig): Promise<{ balance: string; currency: string; isLow: boolean; spendingPaused: boolean }> {
  const j = (await call(config, "/balance", { method: "GET" })) as Record<string, unknown>;
  return { balance: str(j.balance) ?? "?", currency: str(j.currency) ?? "NPR", isLow: j.is_low === true, spendingPaused: j.spending_paused === true };
}

export async function getBotuwaSuppliers(config: BotuwaConfig): Promise<{ provider: string; status: string; account: string; balance: string | null; currency: string | null }[]> {
  const j = (await call(config, "/suppliers", { method: "GET" })) as { data?: Record<string, unknown>[] };
  return (j?.data ?? []).map((s) => ({
    provider: str(s.provider) ?? "?",
    status: str(s.status) ?? "?",
    account: str(s.account_mask) ?? "",
    balance: str(s.balance),
    currency: str(s.currency),
  }));
}

export function verifyBotuwaSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return verifyTimestampedSignature(rawBody, header, secret, nowSeconds);
}
