// The company details in the structured data, the footer and the Contact page all come from
// getSiteInfo(), so they are spelled the same everywhere. Runs against DATABASE_URL (development only).
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { db } = await import("@/server/db");
const { formatPhone, getSiteInfo } = await import("@/server/site-info");
const { organizationLd, storeLd } = await import("@/server/structured-data");

let saved: { key: string; value: unknown }[] = [];

beforeAll(async () => {
  saved = await db.websiteSetting.findMany({ where: { key: { in: ["store", "contact", "social"] } }, select: { key: true, value: true } });
  const set = (key: string, value: object) => db.websiteSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await set("contact", { supportEmail: "help@example.com", supportPhone: "980-0000000", whatsapp: "+977 98 1111 1111", supportHours: "" });
  await set("social", { facebook: "https://facebook.com/example", instagram: "http://not-https.example", tiktok: "", youtube: "https://youtube.com/@example", discord: "", googleBusiness: "https://maps.app.goo.gl/example" });
  await set("store", {
    storeName: "UP Gaming Store", companyName: "U.P. Gaming Store Pvt. Ltd.", tagline: "Trusted game top-ups for Nepal", currency: "NPR",
    registrationNumber: "", panNumber: "", address: "New Road, Kathmandu, Nepal", aboutText: "",
  });
});

afterAll(async () => {
  await db.websiteSetting.deleteMany({ where: { key: { in: ["store", "contact", "social"] } } });
  for (const r of saved) await db.websiteSetting.create({ data: { key: r.key, value: r.value as object } });
});

describe("formatPhone", () => {
  it("writes every Nepali mobile number one way", () => {
    for (const raw of ["9800000000", "980-0000000", "+977 9800000000", "+977-980-0000000", "009779800000000".slice(2)]) {
      expect(formatPhone(raw)).toEqual({ display: "+977 9800000000", tel: "+9779800000000", digits: "9779800000000" });
    }
  });
  it("keeps other numbers as typed, and treats an empty field as no number", () => {
    expect(formatPhone("01-4000000")?.display).toBe("01-4000000");
    expect(formatPhone("  ")).toBeNull();
  });
});

describe("site info and structured data", () => {
  it("Organization and Store carry the same name, phone, email and address", async () => {
    const info = await getSiteInfo();
    const org = organizationLd(info) as unknown as Record<string, unknown>;
    const store = storeLd(info) as unknown as Record<string, unknown>;
    expect(org.name).toBe("UP Gaming Store");
    expect(org.legalName).toBe("U.P. Gaming Store Pvt. Ltd.");
    for (const ld of [org, store]) {
      expect(ld.name).toBe(info.name);
      expect(ld.telephone).toBe("+977 9800000000");
      expect(ld.email).toBe("help@example.com");
      expect(ld.address).toEqual({ "@type": "PostalAddress", streetAddress: "New Road", addressLocality: "Kathmandu", addressCountry: "NP" });
    }
    expect(org.contactPoint).toMatchObject({ contactType: "customer support", telephone: "+977 9811111111", url: "https://wa.me/9779811111111", availableLanguage: ["en", "ne"] });
    expect(String(org.logo)).toMatch(/^https?:\/\/.+\/logo-512\.png$/);
    // Only https profile links are published.
    expect(org.sameAs).toEqual(["https://facebook.com/example", "https://maps.app.goo.gl/example", "https://youtube.com/@example"]);
    expect(store.openingHours).toBe("Mo-Su 00:00-23:59");
    expect(store.openingHoursSpecification).toMatchObject({ opens: "00:00", closes: "23:59" });
    expect(store.parentOrganization).toEqual({ "@id": org["@id"] });
  });
});
