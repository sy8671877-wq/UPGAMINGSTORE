import "server-only";
import { verifyTimestampedSignature } from "../security/webhook-signature";

/**
 * APINepal v2 client (https://apinepal.com/docs/api).
 *
 * - Secrets come only from environment variables, never the database or the browser:
 *     APINEPAL_SECRET_KEY      sk_live_… / sk_test_…   (Authorization: Bearer …)
 *     APINEPAL_WEBHOOK_SECRET  whsec_…                 (verifies X-ANP-Signature)
 *     APINEPAL_BASE_URL        optional, default https://apinepal.com
 * - Amounts are handled as integer paisa. We send NPR with at most 2 decimals and compare
 *   the gateway's `amount_paisa` against our own order total before trusting a payment.
 */

export const APINEPAL_PROVIDER_ID = "apinepal";

export type ApiNepalStatus = "pending" | "succeeded" | "failed";

export type ApiNepalPayment = {
  id: string;
  status: ApiNepalStatus;
  identifier: string;
  amountPaisa: number;
  currency: string;
  checkoutUrl: string | null;
  paidAt: string | null;
  /** Payable QR as a PNG data URL (present when the payment opened on a QR rail). */
  qrPng: string | null;
  /** On phones: one tap opens the customer's banking app with the payment filled in. */
  bankApps: BankApp[];
  raw: Record<string, unknown>;
};

export type BankApp = { id: string; name: string; logoUrl: string | null; openUrl: string };

/** Only links on APINepal's own https host are shown to customers. */
function apinepalLink(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 500) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && (u.hostname === "apinepal.com" || u.hostname.endsWith(".apinepal.com")) ? u.toString() : null;
  } catch {
    return null;
  }
}

function parseBankApps(v: unknown): BankApp[] {
  const apps = (v && typeof v === "object" ? (v as { apps?: unknown }).apps : null) ?? [];
  if (!Array.isArray(apps)) return [];
  return apps.slice(0, 40).flatMap((a) => {
    if (!a || typeof a !== "object") return [];
    const r = a as Record<string, unknown>;
    const openUrl = apinepalLink(r.open_url);
    const name = typeof r.app_name === "string" ? r.app_name : typeof r.name === "string" ? r.name : null;
    if (!openUrl || !name) return [];
    return [{ id: typeof r.id === "string" ? r.id.slice(0, 40) : name, name: name.slice(0, 60), logoUrl: apinepalLink(r.logo_url), openUrl }];
  });
}

export class ApiNepalError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    /** true when the outcome is unknown and the same request may be retried */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ApiNepalError";
  }
}

export type ApiNepalConfig = { secretKey: string; webhookSecret: string | null; baseUrl: string; mode: "live" | "test" };

/** Reads configuration from the environment. Returns null when the gateway is not set up. */
export function getApiNepalConfig(): ApiNepalConfig | null {
  const secretKey = process.env.APINEPAL_SECRET_KEY?.trim();
  if (!secretKey || !/^sk_(live|test)_\S+$/.test(secretKey)) return null;
  const mode = secretKey.startsWith("sk_test_") ? "test" : "live";
  // Test keys only create simulated payments. Never let them mark real orders paid in production
  // unless the operator explicitly opts in (e.g. a staging server).
  if (mode === "test" && process.env.NODE_ENV === "production" && process.env.APINEPAL_ALLOW_TEST_MODE !== "true") return null;
  return {
    secretKey,
    webhookSecret: process.env.APINEPAL_WEBHOOK_SECRET?.trim() || null,
    baseUrl: (process.env.APINEPAL_BASE_URL?.trim() || "https://apinepal.com").replace(/\/$/, ""),
    mode,
  };
}

/** Human-readable reasons the gateway is not usable, for the admin setup panel. */
export function describeApiNepalSetup() {
  const key = process.env.APINEPAL_SECRET_KEY?.trim() ?? "";
  const problems: string[] = [];
  if (!key) problems.push("APINEPAL_SECRET_KEY is not set in the server's .env file.");
  else if (!/^sk_(live|test)_\S+$/.test(key)) problems.push("APINEPAL_SECRET_KEY must be a secret key starting with sk_live_ or sk_test_ (not the pk_ public key).");
  else if (key.startsWith("sk_test_") && process.env.NODE_ENV === "production" && process.env.APINEPAL_ALLOW_TEST_MODE !== "true")
    problems.push("A TEST key is configured on a production server. Use your sk_live_ key (test payments are simulated and must never confirm real orders).");
  const webhook = !!process.env.APINEPAL_WEBHOOK_SECRET?.trim();
  return { configured: problems.length === 0, problems, webhookSecretSet: webhook, mode: key.startsWith("sk_test_") ? "test" : key ? "live" : null };
}

function toPaisa(data: Record<string, unknown>): number {
  if (typeof data.amount_paisa === "number" && Number.isInteger(data.amount_paisa)) return data.amount_paisa;
  if (typeof data.amount === "number" && Number.isFinite(data.amount)) return Math.round(data.amount * 100);
  if (typeof data.amount === "string" && data.amount.trim() !== "" && Number.isFinite(Number(data.amount))) return Math.round(Number(data.amount) * 100);
  throw new ApiNepalError("Gateway response has no amount.", 502, "bad_response", true);
}

export function parsePayment(data: unknown): ApiNepalPayment {
  if (!data || typeof data !== "object") throw new ApiNepalError("Gateway response is empty.", 502, "bad_response", true);
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string" || !d.id) throw new ApiNepalError("Gateway response has no payment id.", 502, "bad_response", true);
  const status = d.status === "succeeded" || d.status === "failed" ? d.status : "pending";
  return {
    id: d.id,
    status,
    identifier: typeof d.identifier === "string" ? d.identifier : "",
    amountPaisa: toPaisa(d),
    currency: typeof d.currency === "string" ? d.currency : "NPR",
    checkoutUrl: typeof d.checkout_url === "string" ? d.checkout_url : null,
    paidAt: typeof d.paid_at === "string" ? d.paid_at : null,
    qrPng: typeof d.qr_png_base64 === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(d.qr_png_base64) && d.qr_png_base64.length < 400_000 ? d.qr_png_base64 : null,
    bankApps: parseBankApps(d.bank_apps),
    raw: d,
  };
}

async function call(config: ApiNepalConfig, path: string, init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string }) {
  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new ApiNepalError(`Could not reach the payment gateway (${(err as Error).name}).`, 503, "network", true);
  }
  let json: { success?: boolean; data?: unknown; code?: string; message?: string } | null = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok || !json || json.success === false) {
    const code = json?.code ?? `http_${res.status}`;
    const retryable = res.status >= 500 || res.status === 429;
    throw new ApiNepalError(json?.message ?? `Payment gateway error (${res.status}).`, res.status, code, retryable);
  }
  return json.data;
}

export async function createApiNepalPayment(
  config: ApiNepalConfig,
  input: {
    amountPaisa: number;
    identifier: string;
    description: string;
    customer: { first_name?: string; email?: string; mobile?: string };
    metadata: Record<string, string>;
    successUrl: string | null;
    cancelUrl: string | null;
    ipnUrl: string | null;
    siteName: string;
    idempotencyKey: string;
    /** Ask for a Fonepay QR in the response (POST /v2/qr/fonepay) instead of the project default. */
    qr?: boolean;
  },
): Promise<ApiNepalPayment> {
  if (!Number.isInteger(input.amountPaisa) || input.amountPaisa < 100) throw new ApiNepalError("Amount must be at least NPR 1.", 422, "invalid_amount", false);
  const data = await call(config, input.qr ? "/v2/qr/fonepay" : "/v2/payments", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: {
      amount: input.amountPaisa / 100,
      currency: "NPR",
      identifier: input.identifier.slice(0, 40),
      description: input.description.slice(0, 200),
      customer: input.customer,
      metadata: input.metadata,
      ...(input.successUrl ? { success_url: input.successUrl } : {}),
      ...(input.cancelUrl ? { cancel_url: input.cancelUrl } : {}),
      ...(input.ipnUrl ? { ipn_url: input.ipnUrl } : {}),
      site_name: input.siteName.slice(0, 60),
      checkout_theme: "dark",
    },
  });
  return parsePayment(data);
}

/** Reads a payment. For pending payments APINepal also re-checks with the provider, so this is safe to poll. */
export async function retrieveApiNepalPayment(config: ApiNepalConfig, id: string): Promise<ApiNepalPayment> {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new ApiNepalError("Invalid payment id.", 400, "invalid_id", false);
  return parsePayment(await call(config, `/v2/payments/${encodeURIComponent(id)}`, { method: "GET" }));
}

/**
 * Verifies an APINepal v2 webhook: `X-ANP-Signature: t=<unix>,v1=<hex>` where
 * v1 = HMAC-SHA256(webhookSecret, t + "." + rawBody). Rejects anything older than 5 minutes.
 */
export function verifyApiNepalSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return verifyTimestampedSignature(rawBody, header, secret, nowSeconds);
}
