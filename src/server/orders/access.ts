import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "../env";
import type { SessionUser } from "../auth/session";
import { hasPermission, PERMISSIONS } from "../auth/permissions";

// Guests get access to orders they placed (or looked up with order number + email/phone) through an
// HMAC-signed, httpOnly cookie listing order ids. Logged-in customers access orders by ownership.
const COOKIE = "upg_order_access";
const MAX_ORDERS = 20;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters).");
  return s;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

async function readGrants(): Promise<string[]> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return [];
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return [];
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return [];
  try {
    const ids = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Array.isArray(ids) ? ids.filter((x) => typeof x === "string").slice(0, MAX_ORDERS) : [];
  } catch {
    return [];
  }
}

export async function grantOrderAccess(orderId: string) {
  const ids = [orderId, ...(await readGrants()).filter((id) => id !== orderId)].slice(0, MAX_ORDERS);
  const payload = Buffer.from(JSON.stringify(ids)).toString("base64url");
  (await cookies()).set(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function canAccessOrder(order: { id: string; userId: string | null }, user: SessionUser | null) {
  if (user && order.userId === user.id) return true;
  if (user && hasPermission(user.permissions, PERMISSIONS.ORDERS_VIEW)) return true;
  // A guest grant never unlocks an order that belongs to a registered account.
  if (order.userId && (!user || order.userId !== user.id)) return false;
  return (await readGrants()).includes(order.id);
}

/**
 * Only the customer who placed the order may act on it as the customer (e.g. review it): the owner
 * of an account order, or, for a guest order, the browser holding its signed grant. Staff who can
 * merely view orders do not count.
 */
export async function isOrderCustomer(order: { id: string; userId: string | null }, user: SessionUser | null) {
  if (order.userId) return !!user && order.userId === user.id;
  return (await readGrants()).includes(order.id);
}
