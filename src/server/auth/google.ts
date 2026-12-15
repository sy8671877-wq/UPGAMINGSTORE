import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "../db";
import { env } from "../env";
import { randomToken } from "../security/crypto";
import { hashPassword } from "./password";
import { createSession } from "./session";
import { hasPermission, PERMISSIONS } from "./permissions";

/**
 * "Continue with Google" (OpenID Connect, authorization code + PKCE).
 *
 *   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET  from Google Cloud → APIs & Services → Credentials
 *   Authorised redirect URI there:           <APP_URL>/api/auth/google/callback
 *
 * The ID token is received straight from Google's token endpoint over TLS with our client secret,
 * so (as OpenID Connect allows) its claims are checked rather than its signature.
 * Only Google-verified emails are accepted. Staff accounts must sign in with their password.
 */

export const GOOGLE_STATE_COOKIE = "upg_google_oauth";
// The endpoint overrides exist only for end-to-end tests against a local stand-in; production always talks to Google.
const testOverride = (v: string | undefined) => (process.env.NODE_ENV !== "production" && v?.trim()) || null;
const AUTH_URL = testOverride(process.env.GOOGLE_AUTH_URL) ?? "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = testOverride(process.env.GOOGLE_TOKEN_URL) ?? "https://oauth2.googleapis.com/token";

export type GoogleConfig = { clientId: string; clientSecret: string; redirectUri: string };

export function getGoogleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: `${env.appUrl}/api/auth/google/callback` };
}

export type GoogleState = { state: string; nonce: string; verifier: string; next: string };

export function newGoogleState(next: string): GoogleState {
  return { state: randomToken(24), nonce: randomToken(24), verifier: randomToken(48), next };
}

export function googleAuthUrl(config: GoogleConfig, s: GoogleState): string {
  const challenge = createHash("sha256").update(s.verifier).digest("base64url");
  const q = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: s.state,
    nonce: s.nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${AUTH_URL}?${q}`;
}

export function encodeState(s: GoogleState) {
  return Buffer.from(JSON.stringify(s)).toString("base64url");
}

export function decodeState(raw: string | undefined): GoogleState | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if ([v.state, v.nonce, v.verifier, v.next].every((x) => typeof x === "string")) return v as GoogleState;
  } catch {}
  return null;
}

export function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class GoogleSignInError extends Error {
  constructor(public code: "failed" | "unverified" | "staff" | "disabled") {
    super(code);
  }
}

export type GoogleClaims = { sub: string; email: string; name: string };

/** Pure claim checks, exported for tests. */
export function checkGoogleClaims(payload: Record<string, unknown>, expect: { clientId: string; nonce: string; now?: number }): GoogleClaims {
  const now = Math.floor((expect.now ?? Date.now()) / 1000);
  const iss = payload.iss;
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") throw new GoogleSignInError("failed");
  const aud = payload.aud;
  if (!(aud === expect.clientId || (Array.isArray(aud) && aud.includes(expect.clientId)))) throw new GoogleSignInError("failed");
  if (typeof payload.exp !== "number" || payload.exp < now - 60) throw new GoogleSignInError("failed");
  if (typeof payload.nonce !== "string" || !sameToken(payload.nonce, expect.nonce)) throw new GoogleSignInError("failed");
  if (typeof payload.sub !== "string" || !payload.sub) throw new GoogleSignInError("failed");
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email || email.length > 120 || payload.email_verified !== true) throw new GoogleSignInError("unverified");
  const rawName = [payload.name, payload.given_name, email.split("@")[0]].find((n) => typeof n === "string" && n.trim().length >= 2) as string;
  const name = rawName.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80);
  return { sub: payload.sub, email, name: name.length >= 2 ? name : "Player" };
}

export async function exchangeGoogleCode(config: GoogleConfig, code: string, s: GoogleState): Promise<GoogleClaims> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code_verifier: s.verifier,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GoogleSignInError("failed");
  }
  const json = (await res.json().catch(() => null)) as { id_token?: string; error?: string } | null;
  if (!res.ok || !json?.id_token) {
    console.error("[google] token exchange failed", res.status, json?.error);
    throw new GoogleSignInError("failed");
  }
  const part = json.id_token.split(".")[1];
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
  } catch {
    throw new GoogleSignInError("failed");
  }
  return checkGoogleClaims(payload, { clientId: config.clientId, nonce: s.nonce });
}

/** Signs the customer in, creating their account on first use. */
export async function signInWithGoogle(claims: GoogleClaims, retried = false): Promise<void> {
  const existing = await db.user.findUnique({ where: { email: claims.email }, include: { role: true } });
  if (existing) {
    if (!existing.isActive) throw new GoogleSignInError("disabled");
    if (hasPermission(existing.role.permissions, PERMISSIONS.ADMIN_ACCESS)) throw new GoogleSignInError("staff");
    await createSession(existing.id, false);
    await db.user.update({ where: { id: existing.id }, data: { lastLoginAt: new Date() } });
    return;
  }
  const role = await db.role.findUniqueOrThrow({ where: { name: "customer" } });
  // No password: the account is opened with Google. "Forgot password" can add one later.
  let user;
  try {
    user = await db.user.create({
      data: { name: claims.name, email: claims.email, passwordHash: await hashPassword(randomToken(32)), roleId: role.id, lastLoginAt: new Date() },
    });
  } catch (err) {
    // Two sign-ins at once for a brand-new email: the other request created it, so sign in to that.
    if ((err as { code?: string }).code === "P2002" && !retried) return signInWithGoogle(claims, true);
    throw err;
  }
  await db.order.updateMany({ where: { customerEmail: claims.email, userId: null }, data: { userId: user.id } });
  await createSession(user.id, false);
}
