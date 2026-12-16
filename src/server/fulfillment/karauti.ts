import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { verifyTimestampedSignature } from "../security/webhook-signature";
import { SupplierApiError } from "./supplier-error";

/**
 * Karauti API client (https://karauti.com/docs): automatic game top-ups placed on the shop's OWN
 * supplier account (UniPin, Smile.one, BDGamesBazar, NetEase) that is connected in the Karauti console.
 *
 * Secrets come only from environment variables, never the database or the browser:
 *   KARAUTI_MERCHANT_ID      e.g. M2608…       (Console → Settings → Secret Key)
 *   KARAUTI_SECRET_KEY       sk_live_…         signs every request (HMAC-SHA256); never sent
 *   KARAUTI_WEBHOOK_SECRET   whsec_…           verifies X-Karauti-Signature on callbacks (optional)
 *   KARAUTI_BASE_URL         optional, default https://karauti.com/api/v1
 *
 * Money safety rules from Karauti's docs that this module follows:
 *  - our reference is sent as order_id; sending the same order_id again returns the FIRST order, so a
 *    retry of the same request can never buy twice;
 *  - a new order always answers status 0 (processing). A timeout or HTTP error means "unknown":
 *    the same order_id is sent again or looked up, never a new one;
 *  - status 24 means "checking": it may already be delivered, so it is never retried or refunded.
 */

export const KARAUTI_PROVIDER_ID = "karauti";

export class KarautiError extends SupplierApiError {
  constructor(message: string, status: number, code: string, retryable: boolean) {
    super(message, status, code, retryable);
    this.name = "KarautiError";
  }
}

export type KarautiConfig = { merchantId: string; secretKey: string; webhookSecret: string | null; baseUrl: string; mode: "live" | "test" };

const KEY_RE = /^sk_(live|test)_\S+$/;
const MERCHANT_RE = /^[A-Za-z0-9_-]{3,40}$/;

export function getKarautiConfig(): KarautiConfig | null {
  const merchantId = process.env.KARAUTI_MERCHANT_ID?.trim() ?? "";
  const secretKey = process.env.KARAUTI_SECRET_KEY?.trim() ?? "";
  if (!MERCHANT_RE.test(merchantId) || !KEY_RE.test(secretKey)) return null;
  const mode = secretKey.startsWith("sk_test_") ? "test" : "live";
  // A test key must never complete real orders on the live shop unless the operator opts in.
  if (mode === "test" && process.env.NODE_ENV === "production" && process.env.KARAUTI_ALLOW_TEST_MODE !== "true") return null;
  return {
    merchantId,
    secretKey,
    webhookSecret: process.env.KARAUTI_WEBHOOK_SECRET?.trim() || null,
    baseUrl: (process.env.KARAUTI_BASE_URL?.trim() || "https://karauti.com/api/v1").replace(/\/$/, ""),
    mode,
  };
}

/** Human-readable setup problems, for the admin page. Never returns a key. */
export function describeKarautiSetup() {
  const merchantId = process.env.KARAUTI_MERCHANT_ID?.trim() ?? "";
  const key = process.env.KARAUTI_SECRET_KEY?.trim() ?? "";
  const problems: string[] = [];
  if (!merchantId) problems.push("KARAUTI_MERCHANT_ID is not set in the server's .env file.");
  else if (!MERCHANT_RE.test(merchantId)) problems.push("KARAUTI_MERCHANT_ID looks wrong (copy it from Karauti → Settings → Secret Key).");
  if (!key) problems.push("KARAUTI_SECRET_KEY is not set in the server's .env file.");
  else if (!KEY_RE.test(key)) problems.push("KARAUTI_SECRET_KEY must be a Karauti secret key starting with sk_live_.");
  else if (key.startsWith("sk_test_") && process.env.NODE_ENV === "production" && process.env.KARAUTI_ALLOW_TEST_MODE !== "true") {
    problems.push("KARAUTI_SECRET_KEY is a test key (sk_test_). Use the live key on the real shop.");
  }
  return { configured: problems.length === 0, problems, webhookSecretSet: !!process.env.KARAUTI_WEBHOOK_SECRET?.trim() };
}

/**
 * The six signed lines from Karauti's Authentication page, HMAC-SHA256 with the secret key, lowercase hex:
 * merchant_id, timestamp, nonce, method, exact path, sha256(raw body).
 */
export function signKarautiRequest(args: { secretKey: string; merchantId: string; timestamp: string; nonce: string; method: string; path: string; body: string }): string {
  const bodyHash = createHash("sha256").update(args.body, "utf8").digest("hex");
  return createHmac("sha256", args.secretKey)
    .update([args.merchantId, args.timestamp, args.nonce, args.method, args.path, bodyHash].join("\n"))
    .digest("hex");
}

/** Karauti's order status codes (docs → Order status). */
export type KarautiStatus = 0 | 1 | 2 | 11 | 23 | 24;

export type KarautiOrder = {
  orderId: string;
  trxId: string | null;
  status: KarautiStatus;
  failureCode: string | null;
  message: string | null;
  sku: string | null;
  target: string | null;
  nickname: string | null;
  sn: string | null;
  fee: string | null;
  balance: string | null;
  raw: Record<string, unknown>;
};

export type KarautiProduct = {
  code: string;
  name: string;
  game: string;
  gameCode: string;
  region: string | null;
  supplier: string;
  cost: string;
  costUnit: string;
  available: boolean;
  connected: boolean;
  kind: string;
  inputs: string[];
};

const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : null);
const STATUSES: KarautiStatus[] = [0, 1, 2, 11, 23, 24];

export function parseKarautiOrder(data: unknown): KarautiOrder {
  if (!data || typeof data !== "object") throw new KarautiError("Empty response from Karauti.", 502, "BAD_RESPONSE", true);
  const d = data as Record<string, unknown>;
  const orderId = str(d.order_id);
  if (!orderId) throw new KarautiError("Karauti response has no order_id.", 502, "BAD_RESPONSE", true);
  const n = typeof d.status === "number" ? d.status : Number(d.status);
  // An unknown status is treated as "still processing": never as delivered, never as failed.
  const status = (STATUSES as number[]).includes(n) ? (n as KarautiStatus) : 0;
  return {
    orderId,
    trxId: str(d.trx_id),
    status,
    failureCode: str(d.failure_code),
    message: str(d.message),
    sku: str(d.sku),
    target: str(d.target),
    nickname: str(d.nickname),
    sn: str(d.sn),
    fee: str(d.fee),
    balance: str(d.balance),
    raw: d,
  };
}

/** Signs and sends one request. Returns the success envelope's `data` and `meta`. */
async function request(config: KarautiConfig, path: string, payload: Record<string, unknown>): Promise<{ data: unknown; meta: Record<string, unknown> }> {
  const url = `${config.baseUrl}${path}`;
  const body = JSON.stringify({ merchant_id: config.merchantId, ...payload });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(16).toString("hex");
  const signature = signKarautiRequest({
    secretKey: config.secretKey,
    merchantId: config.merchantId,
    timestamp,
    nonce,
    method: "POST",
    path: new URL(url).pathname,
    body,
  });
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Karauti-Timestamp": timestamp,
        "X-Karauti-Nonce": nonce,
        "X-Karauti-Signature": signature,
      },
      body, // exactly the string that was hashed
      cache: "no-store",
      redirect: "error", // an http:// redirect would mean the request was not run
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new KarautiError(`Could not reach Karauti (${(err as Error).name}).`, 503, "NETWORK", true);
  }
  let json: Record<string, unknown> | null = null;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    /* non-JSON body */
  }
  if (!res.ok || json?.status !== 1) {
    const code = str(json?.failure_code) ?? `HTTP_${res.status}`;
    const message = str(json?.error_msg) ?? `Karauti error (${res.status}).`;
    // 429 / 5xx / anything unexpected: the outcome is unknown. Other 4xx: refused, nothing ordered.
    const retryable = res.status === 429 || res.status >= 500 || (res.ok && json?.status !== 0);
    throw new KarautiError(message.slice(0, 300), res.status, code, retryable);
  }
  return { data: json.data, meta: json.meta && typeof json.meta === "object" ? (json.meta as Record<string, unknown>) : {} };
}

async function call(config: KarautiConfig, path: string, payload: Record<string, unknown>): Promise<unknown> {
  return (await request(config, path, payload)).data;
}

/** POST /transaction. Re-sending the same orderId returns the original order instead of buying again. */
export async function createKarautiOrder(config: KarautiConfig, input: { sku: string; userId: string; serverId: string | null; orderId: string }): Promise<KarautiOrder> {
  return parseKarautiOrder(
    await call(config, "/transaction", {
      order_id: input.orderId,
      sku: input.sku,
      user_id: input.userId,
      ...(input.serverId ? { server_id: input.serverId } : {}),
    }),
  );
}

/** POST /transaction/{order_id}. Free; safe to call as often as needed. */
export async function getKarautiOrder(config: KarautiConfig, orderId: string): Promise<KarautiOrder> {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(orderId)) throw new KarautiError("Invalid order reference.", 400, "INVALID_REF", false);
  return parseKarautiOrder(await call(config, `/transaction/${encodeURIComponent(orderId)}`, { order_id: orderId }));
}

let productCache: { at: number; products: KarautiProduct[] } | null = null;

/** Every product the shop can sell (all pages), cached for 5 minutes. */
export async function listKarautiProducts(config: KarautiConfig, { fresh = false } = {}): Promise<KarautiProduct[]> {
  if (!fresh && productCache && Date.now() - productCache.at < 5 * 60_000) return productCache.products;
  const products: KarautiProduct[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page++) {
    const res = await request(config, "/products", { limit: 500, ...(cursor ? { cursor } : {}) });
    for (const p of Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : []) {
      const game = p.game && typeof p.game === "object" ? (p.game as Record<string, unknown>) : {};
      products.push({
        code: str(p.code) ?? "",
        name: str(p.name) ?? "",
        game: str(game.name) ?? "",
        gameCode: str(game.code) ?? "",
        region: str(game.region),
        supplier: str(p.supplier) ?? "",
        cost: str(p.cost) ?? "",
        costUnit: str(p.cost_unit) ?? "",
        available: p.available === true,
        connected: p.connected === true,
        kind: str(p.kind) ?? "topup",
        inputs: Array.isArray(p.inputs) ? p.inputs.filter((x): x is string => typeof x === "string") : [],
      });
    }
    cursor = str(res.meta.next_cursor);
    if (!cursor) break;
  }
  productCache = { at: Date.now(), products };
  return products;
}

export async function getKarautiSuppliers(config: KarautiConfig): Promise<{ code: string; name: string; available: boolean; connected: boolean; note: string | null; games: string[] }[]> {
  const data = (await call(config, "/suppliers", {})) as Record<string, unknown>[] | null;
  return (data ?? []).map((s) => ({
    code: str(s.code) ?? "?",
    name: str(s.name) ?? str(s.code) ?? "?",
    available: s.available === true,
    connected: s.connected === true,
    note: str(s.note),
    games: Array.isArray(s.games) ? s.games.map((g) => str((g as Record<string, unknown>)?.name) ?? "").filter(Boolean) : [],
  }));
}

/** X-Karauti-Signature: t=<unix>,v1=<hex>, v1 = HMAC-SHA256(whsec, `${t}.${rawBody}`), at most 5 minutes old. */
export function verifyKarautiSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return verifyTimestampedSignature(rawBody, header, secret, nowSeconds);
}
