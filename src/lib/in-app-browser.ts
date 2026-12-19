/**
 * Apps like Messenger, Facebook and Instagram open links in their own small browser. Google refuses
 * to sign anyone in there ("Error 403: disallowed_useragent"), and its sign-ins and cookies are not
 * shared with Chrome or Safari. This spots those browsers from the user agent so the store can say so
 * and offer to open the page in the phone's real browser.
 */
export type InAppBrowser = { app: string; os: "android" | "ios" | "other" };

const APPS: [RegExp, string][] = [
  [/MessengerForiOS|MessengerLiteForiOS|\bOrca-Android\b|FB_IAB\/MESSENGER|FBAN\/Messenger/i, "Messenger"],
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|\[FB/i, "Facebook"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/Snapchat/i, "Snapchat"],
  [/\bLine\//i, "LINE"],
  [/\bViber\b/i, "Viber"],
  [/WhatsApp/i, "WhatsApp"],
];

export function detectInAppBrowser(ua: string | null | undefined): InAppBrowser | null {
  if (!ua) return null;
  const os = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "ios" : "other";
  for (const [re, app] of APPS) if (re.test(ua)) return { app, os };
  // Any other Android app that shows pages in a WebView marks itself with "; wv)".
  if (os === "android" && /; wv\)/.test(ua)) return { app: "this app", os };
  return null;
}

/** An Android link that opens the same page in Chrome (or the default browser if Chrome is missing). */
export function androidBrowserIntent(href: string): string {
  const u = new URL(href);
  const fallback = encodeURIComponent(u.href);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}
