import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decodeState, exchangeGoogleCode, getGoogleConfig, GOOGLE_STATE_COOKIE, GoogleSignInError, sameToken, signInWithGoogle } from "@/server/auth/google";

export const dynamic = "force-dynamic";

/** Google sends the customer back here with ?code&state (or ?error when they cancel). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const saved = decodeState(jar.get(GOOGLE_STATE_COOKIE)?.value);
  jar.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });
  const config = getGoogleConfig();
  if (!config) redirect("/login?error=google_off");
  if (url.searchParams.get("error")) redirect("/login?error=google_cancelled");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!saved || !code || !state || code.length > 2000 || !sameToken(state, saved.state)) redirect("/login?error=google_failed");

  let failure: string | null = null;
  try {
    const claims = await exchangeGoogleCode(config, code, saved);
    await signInWithGoogle(claims);
  } catch (err) {
    if (!(err instanceof GoogleSignInError)) console.error("[google] sign-in", err);
    failure = err instanceof GoogleSignInError ? err.code : "failed";
  }
  if (failure) redirect(`/login?error=google_${failure}&next=${encodeURIComponent(saved.next)}`);
  redirect(saved.next);
}
