import "server-only";
import { cache } from "react";
import { z } from "zod";
import { db } from "./db";

// Every setting group has a schema and defaults; the admin edits them in /admin/settings & /admin/content.
export const settingSchemas = {
  store: z.object({
    storeName: z.string().min(1).max(80),
    companyName: z.string().min(1).max(120),
    tagline: z.string().max(160),
    currency: z.literal("NPR"),
    registrationNumber: z.string().max(80),
    panNumber: z.string().max(40),
    /** Year the company was registered, e.g. "2025". Empty = not shown. */
    registeredYear: z.string().regex(/^(|(19|20)\d{2})$/),
    address: z.string().max(200),
    aboutText: z.string().max(4000),
  }),
  contact: z.object({
    supportEmail: z.string().max(120),
    supportPhone: z.string().max(40),
    whatsapp: z.string().max(40),
    supportHours: z.string().max(120),
  }),
  social: z.object({
    facebook: z.string().max(200),
    instagram: z.string().max(200),
    tiktok: z.string().max(200),
    youtube: z.string().max(200),
    discord: z.string().max(200),
    /** Google Business Profile link (maps.app.goo.gl, g.page, google.com/maps…). */
    googleBusiness: z.string().max(300),
  }),
  checkout: z.object({
    orderInstructions: z.string().max(2000),
    paymentInstructions: z.string().max(2000),
    paymentWindowHours: z.number().int().min(1).max(168),
    guestCheckout: z.boolean(),
  }),
  homepage: z.object({
    searchPlaceholder: z.string().max(80),
    whyTitle: z.string().max(80),
    whyItems: z.array(z.object({ title: z.string().max(60), text: z.string().max(200), icon: z.string().max(30) })).max(6),
    trustStats: z.array(z.object({ value: z.string().max(20), label: z.string().max(40) })).max(4),
    announcement: z.string().max(200),
    /** The "Recently delivered" strip under the header, on every store page. */
    recentDeliveries: z.boolean(),
  }),
  policies: z.object({
    privacy: z.string().max(20000),
    terms: z.string().max(20000),
    refund: z.string().max(20000),
  }),
};

export type SettingKey = keyof typeof settingSchemas;
export type Settings = { [K in SettingKey]: z.infer<(typeof settingSchemas)[K]> };

export const DEFAULT_SETTINGS: Settings = {
  store: {
    storeName: "UP Gaming Store",
    companyName: "U.P. Gaming Store Pvt. Ltd.",
    tagline: "Trusted game top-ups for Nepal",
    currency: "NPR",
    registrationNumber: "",
    panNumber: "",
    registeredYear: "",
    address: "Kathmandu, Nepal",
    aboutText:
      "UP Gaming Store is a Nepal-based digital store for game top-ups, gift cards and gaming subscriptions. Online payments are confirmed automatically, payment screenshots are checked by our team, and nothing is delivered before a payment is confirmed. You can follow every order until it is delivered.",
  },
  contact: { supportEmail: "", supportPhone: "", whatsapp: "", supportHours: "24/7 (every day, 24 hours)" },
  social: { facebook: "", instagram: "", tiktok: "", youtube: "", discord: "", googleBusiness: "" },
  checkout: {
    orderInstructions: "Double-check your Player ID and Server/Zone ID. Top-ups sent to a wrong ID cannot be reversed.",
    paymentInstructions:
      "Scan the Fonepay QR with any Nepali banking or wallet app, pay the exact amount shown, then upload a clear screenshot of the successful payment and enter the transaction ID.",
    paymentWindowHours: 24,
    guestCheckout: true,
  },
  homepage: {
    searchPlaceholder: "Search Free Fire, PUBG UC, gift cards…",
    whyTitle: "Why players choose UP",
    whyItems: [
      { title: "Fast service", text: "Orders are processed by our team as soon as your payment is verified.", icon: "zap" },
      { title: "Secure payments", text: "Pay through Fonepay QR. Every payment is checked by hand before delivery.", icon: "shield-check" },
      { title: "Trusted top-ups", text: "Clear prices in NPR, real order tracking, and a support team that answers.", icon: "badge-check" },
    ],
    trustStats: [],
    announcement: "",
    recentDeliveries: true,
  },
  policies: { privacy: "", terms: "", refund: "" },
};

export const getSettings = cache(async (): Promise<Settings> => {
  const rows = await db.websiteSetting.findMany();
  const result = structuredClone(DEFAULT_SETTINGS) as Settings;
  for (const row of rows) {
    const key = row.key as SettingKey;
    const schema = settingSchemas[key];
    if (!schema) continue;
    const merged = { ...(DEFAULT_SETTINGS[key] as object), ...(row.value as object) };
    const parsed = schema.safeParse(merged);
    if (parsed.success) (result as Record<string, unknown>)[key] = parsed.data;
  }
  return result;
});

export async function saveSetting<K extends SettingKey>(key: K, value: Settings[K]) {
  const parsed = settingSchemas[key].parse(value);
  await db.websiteSetting.upsert({
    where: { key },
    create: { key, value: parsed as object },
    update: { value: parsed as object },
  });
}
