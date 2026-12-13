import "server-only";
import { headers } from "next/headers";
import { env } from "../env";

export async function getRequestMeta(): Promise<{ ip: string; userAgent: string }> {
  const h = await headers();
  let ip = "unknown";
  if (env.trustProxy) {
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  } else {
    ip = h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  }
  return { ip: ip.slice(0, 64), userAgent: (h.get("user-agent") ?? "").slice(0, 300) };
}

/** Same-origin check for route handlers (server actions get this from Next.js automatically). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.method === "GET" || request.method === "HEAD";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
