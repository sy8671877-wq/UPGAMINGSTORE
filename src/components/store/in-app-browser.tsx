"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { androidBrowserIntent, detectInAppBrowser, type InAppBrowser } from "@/lib/in-app-browser";

function useInAppBrowser() {
  const [found, setFound] = useState<InAppBrowser | null>(null);
  useEffect(() => setFound(detectInAppBrowser(navigator.userAgent)), []);
  return found;
}

function OpenInBrowser({ iab, className }: { iab: InAppBrowser; className?: string }) {
  const [copied, setCopied] = useState(false);
  const [href, setHref] = useState("");
  useEffect(() => setHref(window.location.href), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      const t = document.createElement("textarea");
      t.value = window.location.href;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        {iab.os === "android" && href && (
          <a href={androidBrowserIntent(href)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#1f1f1f]" data-testid="open-in-chrome">
            <ExternalLink className="size-4" /> Open in Chrome
          </a>
        )}
        <button type="button" onClick={() => void copy()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line-strong px-4 text-sm font-semibold">
          {copied ? <><Check className="size-4 text-success" /> Link copied</> : <><Copy className="size-4" /> Copy link</>}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        {iab.os === "ios"
          ? "Or tap ⋯ / the menu at the top, then “Open in browser” (Safari or Chrome)."
          : "Or tap ⋮ at the top, then “Open in Chrome” / “Open in browser”. You can also paste the copied link in Chrome."}
      </p>
    </div>
  );
}

/**
 * Shown at the top of the store inside Messenger, Facebook, Instagram, TikTok and similar app browsers:
 * Google sign-in can't work there, so offer to open the page in the phone's real browser. Buying as a
 * guest works fine inside the app, so the customer can also just carry on.
 */
export function InAppBrowserBanner() {
  const iab = useInAppBrowser();
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(sessionStorage.getItem("upg_iab_closed") === "1"), []);
  if (!iab || closed) return null;
  return (
    <div className="border-b border-amber-400/30 bg-amber-400/10 px-4 py-3" role="region" aria-label="Open in your browser" data-testid="in-app-banner">
      <div className="container-x relative px-0 pr-8">
        <p className="text-sm font-semibold">You opened this inside {iab.app}.</p>
        <p className="mt-0.5 text-xs text-muted">For the smoothest top-up and Google sign-in, open it in Chrome or Safari. You can also buy right here without an account.</p>
        <OpenInBrowser iab={iab} className="mt-2.5" />
        <button
          type="button"
          onClick={() => { sessionStorage.setItem("upg_iab_closed", "1"); setClosed(true); }}
          className="absolute right-0 top-0 grid size-8 place-items-center rounded-full text-muted hover:text-fg"
          aria-label="Close"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Wraps the Google button: inside an app browser Google blocks sign-in, so explain and offer the way out. */
export function GoogleInAppGuard({ children }: { children: ReactNode }) {
  const iab = useInAppBrowser();
  if (!iab) return <>{children}</>;
  return (
    <div className="mb-6 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4" data-testid="google-blocked">
      <p className="text-sm font-semibold">Google sign-in doesn&apos;t work inside {iab.app}.</p>
      <p className="mt-1 text-xs text-muted">Google blocks it in app browsers. Open this page in Chrome or Safari to continue with Google, sign in with email and password below, or go back and buy without an account.</p>
      <OpenInBrowser iab={iab} className="mt-3" />
    </div>
  );
}
