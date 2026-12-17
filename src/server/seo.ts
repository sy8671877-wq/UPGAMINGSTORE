import "server-only";
import type { Metadata } from "next";
import { getSettings } from "@/server/settings";
import { clip, fitDescription } from "@/lib/seo-text";
import { env } from "@/server/env";

type PageMeta = {
  /** Short page title; the root layout adds " · <store name>". */
  title: string;
  /**
   * Unique description for this page. "{store}" is replaced by the store name.
   * An array is a main sentence plus optional extras: each extra is added only if it still fits.
   */
  description: string | string[];
  /** Path of the page's main address, e.g. "/games". Becomes the canonical link. */
  path: string;
  /** Path or URL of a share image (product art, etc.). */
  image?: string | null;
  /** Keep the page out of search results (account, cart, sign-in…). */
  noindex?: boolean;
};

/**
 * Title, description, canonical link and social-share tags for one page.
 * Open Graph and Twitter tags replace the parent's rather than merge, so they are built in full here.
 */
export async function pageMeta({ title, description, path, image, noindex }: PageMeta): Promise<Metadata> {
  const { store } = await getSettings();
  const desc = clip(fitDescription(description, store.storeName));
  const fullTitle = `${title} · ${store.storeName}`;
  // Every page names its share image itself: Next.js treats a missing `images` as "none", so
  // pages without their own picture get the site's default card (logo + name), never a random
  // picture that Facebook happens to find on the page.
  const images = image ? [{ url: absoluteUrl(image), alt: title }] : [defaultShareImage(store.storeName)];
  return {
    title,
    description: desc,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: store.storeName, locale: "en_NP", url: path, title: fullTitle, description: desc, images },
    twitter: { card: "summary_large_image", title: fullTitle, description: desc, images },
    ...(noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

/** The site-wide share card in public/og-image.png (made by scripts/make-og-image.mjs). */
export function defaultShareImage(storeName: string) {
  return { url: absoluteUrl("/og-image.png"), width: 1200, height: 630, alt: `${storeName} — game top-ups in Nepal`, type: "image/png" };
}

/** Absolute address on this site (APP_URL + path), for structured data and share tags. */
export function absoluteUrl(path: string): string {
  return path === "/" ? env.appUrl : `${env.appUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
