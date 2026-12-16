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
  const images = image ? [{ url: image }] : undefined;
  return {
    title,
    description: desc,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: store.storeName, locale: "en_NP", url: path, title: fullTitle, description: desc, images },
    twitter: { card: image ? "summary_large_image" : "summary", title: fullTitle, description: desc, images: image ? [image] : undefined },
    ...(noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

/** Absolute address on this site (APP_URL + path), for structured data and share tags. */
export function absoluteUrl(path: string): string {
  return path === "/" ? env.appUrl : `${env.appUrl}${path.startsWith("/") ? path : `/${path}`}`;
}
