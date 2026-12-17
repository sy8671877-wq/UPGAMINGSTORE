import "server-only";
import { cache } from "react";
import { getSettings } from "@/server/settings";
import { getPaymentWording } from "@/server/payments/wording";
import { absoluteUrl } from "@/server/seo";
import type { SocialIconName } from "@/components/store/social-icon";

/**
 * Who we are, in one place. The Organization and Store structured data, the footer, the
 * Contact page and the About page all read these values, so the name, phone, email and
 * address are spelled the same everywhere (search engines compare them).
 *
 * Fixed facts live here in code. Contact details and social links are filled in by the
 * admin in Admin → Settings and are passed through the helpers below, so a number typed
 * as "9800000000" or "+977-9800000000" still shows as "+977 9800000000" on every page.
 */
export const SITE_FACTS = {
  locality: "Kathmandu",
  countryCode: "NP",
  countryName: "Nepal",
  languages: ["en", "ne"] as const,
  logoPath: "/logo-512.png",
  /** Support hours. Shown on the site and sent as openingHours, so change them here only. */
  hours: {
    days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const,
    // Open around the clock. 00:00–23:59 every day is how schema.org (and Google) write 24 hours.
    opens: "00:00",
    closes: "23:59",
    /** schema.org openingHours text for the same hours. */
    schema: "Mo-Su 00:00-23:59",
    text: "24/7 (every day, 24 hours)",
  },
} as const;

export type Phone = {
  /** Shown on pages and sent in structured data, e.g. "+977 9800000000". */
  display: string;
  /** For tel: links, e.g. "+9779800000000". */
  tel: string;
  /** Digits with country code, for https://wa.me/<digits>. */
  digits: string;
};

/**
 * One spelling for a phone number. Nepali mobile numbers (10 digits starting with 9, with or
 * without 977) become "+977 98XXXXXXXX". Anything else keeps the admin's text.
 */
export function formatPhone(raw: string): Phone | null {
  const text = raw.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  if (!digits) return null;
  const national = digits.length === 13 && digits.startsWith("977") ? digits.slice(3) : digits.length === 10 && digits.startsWith("9") ? digits : null;
  if (national) return { display: `+977 ${national}`, tel: `+977${national}`, digits: `977${national}` };
  const plus = text.startsWith("+") ? "+" : "";
  return { display: text.replace(/\s+/g, " "), tel: `${plus}${digits}`, digits };
}

const SOCIAL_LABELS: [Exclude<SocialIconName, "whatsapp">, string][] = [
  ["facebook", "Facebook"],
  ["google", "Google"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["youtube", "YouTube"],
  ["discord", "Discord"],
];

/** Settings key for each profile; the Google Business Profile is stored as googleBusiness. */
const SOCIAL_KEY = { facebook: "facebook", instagram: "instagram", tiktok: "tiktok", youtube: "youtube", discord: "discord", google: "googleBusiness" } as const;

export type SiteInfo = Awaited<ReturnType<typeof getSiteInfo>>;

export const getSiteInfo = cache(async () => {
  const [s, w] = await Promise.all([getSettings(), getPaymentWording()]);
  const name = s.store.storeName.trim();
  const legalName = s.store.companyName.trim();
  const email = s.contact.supportEmail.trim() || null;
  const phone = formatPhone(s.contact.supportPhone);
  const whatsapp = formatPhone(s.contact.whatsapp);

  // "Shop 4, New Road, Kathmandu, Nepal" → street "Shop 4, New Road"; city and country are fixed above.
  const addressText = s.store.address.trim() || `${SITE_FACTS.locality}, ${SITE_FACTS.countryName}`;
  const street = addressText
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && !new RegExp(`^(${SITE_FACTS.locality}|${SITE_FACTS.countryName}|${SITE_FACTS.countryCode})$`, "i").test(p))
    .join(", ");

  const socials = SOCIAL_LABELS.map(([icon, label]) => ({ icon, label, url: s.social[SOCIAL_KEY[icon]].trim() })).filter((x) => /^https:\/\/\S+$/i.test(x.url));

  // Only promises what checkout offers right now (see payments/wording.ts).
  const description = [`${name} is a Nepal-based store for game top-ups and gift cards, priced in Nepali rupees (NPR).`, w.payWith].filter(Boolean).join(" ");
  const paymentMethods = w.hasOnline ? ["Fonepay QR", "eSewa", "Khalti"] : w.hasManual ? ["Fonepay QR"] : [];

  return {
    name,
    legalName,
    tagline: s.store.tagline,
    description,
    paymentMethods,
    url: absoluteUrl("/"),
    logo: absoluteUrl(SITE_FACTS.logoPath),
    email,
    phone,
    whatsapp,
    whatsappUrl: whatsapp ? `https://wa.me/${whatsapp.digits}` : null,
    address: { text: addressText, street: street || null, locality: SITE_FACTS.locality, countryCode: SITE_FACTS.countryCode, countryName: SITE_FACTS.countryName },
    hours: SITE_FACTS.hours,
    languages: SITE_FACTS.languages,
    socials,
    registrationNumber: s.store.registrationNumber.trim() || null,
    panNumber: s.store.panNumber.trim() || null,
    registeredYear: s.store.registeredYear || null,
  };
});
