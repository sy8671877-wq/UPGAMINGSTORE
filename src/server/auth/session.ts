import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "../db";
import { env } from "../env";
import { randomToken, sha256 } from "../security/crypto";
import { getRequestMeta } from "../security/request";

export const SESSION_COOKIE = "upg_session";
const SESSION_DAYS = 30;
const ADMIN_SESSION_DAYS = 1; // staff sessions expire sooner
const TOUCH_INTERVAL_MS = 15 * 60 * 1000;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: string;
  permissions: string[];
  /** approved reseller (pays reseller prices) */
  isReseller: boolean;
};

export async function createSession(userId: string, isStaff: boolean) {
  const token = randomToken(32);
  const { ip, userAgent } = await getRequestMeta();
  const days = isStaff ? ADMIN_SESSION_DAYS : SESSION_DAYS;
  const expiresAt = new Date(Date.now() + days * 86400_000);
  await db.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt, ipAddress: ip, userAgent },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** Resolves the current user from the session cookie. Cached per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { include: { role: true } } },
  });
  if (!session) return null;
  if (session.expiresAt < new Date() || !session.user.isActive) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  const u = session.user;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    phone: u.phone,
    role: u.role.name,
    permissions: u.role.permissions,
    isReseller: u.isReseller,
  };
});

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(SESSION_COOKIE);
}

export async function destroyAllSessionsForUser(userId: string) {
  await db.session.deleteMany({ where: { userId } });
}
