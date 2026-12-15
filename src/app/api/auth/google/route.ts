import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/server/env";
import { encodeState, getGoogleConfig, GOOGLE_STATE_COOKIE, googleAuthUrl, newGoogleState } from "@/server/auth/google";
import { enforceRateLimit, RateLimitError, RATE_LIMITS } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n.slice(0, 300) : "/account";
}

/** Starts "Continue with Google": remembers state/nonce/PKCE in a short-lived cookie and goes to Google. */
export async function GET(request: Request) {
  const config = getGoogleConfig();
  if (!config) redirect("/login?error=google_off");
  try {
    await enforceRateLimit(RATE_LIMITS.googleSignIn);
  } catch (err) {
    if (err instanceof RateLimitError) redirect("/login?error=google_busy");
    throw err;
  }
  const s = newGoogleState(safeNext(new URL(request.url).searchParams.get("next")));
  (await cookies()).set(GOOGLE_STATE_COOKIE, encodeState(s), {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax", // sent on Google's top-level redirect back to us
    path: "/api/auth/google",
    maxAge: 600,
  });
  redirect(googleAuthUrl(config, s));
}
