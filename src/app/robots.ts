import type { MetadataRoute } from "next";
import { env } from "@/server/env";

// Read at request time so the sitemap address follows APP_URL.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = env.appUrl;
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Private or per-customer pages: nothing useful for search, and some carry order details.
      disallow: [
        "/admin",
        "/api/",
        "/account",
        "/orders/",
        "/cart",
        "/checkout",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
