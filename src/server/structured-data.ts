import "server-only";
import type { ContactPoint, OpeningHoursSpecification, Organization, PostalAddress, Store, WebSite, WithContext } from "schema-dts";
import { absoluteUrl } from "@/server/seo";
import type { SiteInfo } from "@/server/site-info";

export const ORGANIZATION_ID = absoluteUrl("/#organization");

function postalAddress(i: SiteInfo): PostalAddress {
  return {
    "@type": "PostalAddress",
    ...(i.address.street ? { streetAddress: i.address.street } : {}),
    addressLocality: i.address.locality,
    addressCountry: i.address.countryCode,
  };
}

function openingHours(i: SiteInfo): OpeningHoursSpecification {
  return { "@type": "OpeningHoursSpecification", dayOfWeek: [...i.hours.days], opens: i.hours.opens, closes: i.hours.closes };
}

function contactPoint(i: SiteInfo): ContactPoint {
  // WhatsApp is the main support line; the phone number stands in when no WhatsApp number is set.
  const line = i.whatsapp ?? i.phone;
  return {
    "@type": "ContactPoint",
    contactType: "customer support",
    availableLanguage: [...i.languages],
    areaServed: i.address.countryCode,
    hoursAvailable: openingHours(i),
    ...(line ? { telephone: line.display } : {}),
    ...(i.whatsappUrl ? { url: i.whatsappUrl } : {}),
    ...(i.email ? { email: i.email } : {}),
  };
}

/** The company, on every store page. Fields that are not filled in are left out rather than sent empty. */
export function organizationLd(i: SiteInfo): WithContext<Organization> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: i.name,
    legalName: i.legalName,
    url: i.url,
    logo: i.logo,
    description: i.description,
    ...(i.email ? { email: i.email } : {}),
    ...(i.phone ? { telephone: i.phone.display } : {}),
    address: postalAddress(i),
    contactPoint: contactPoint(i),
    ...(i.socials.length ? { sameAs: i.socials.map((s) => s.url) } : {}),
  };
}

export function websiteLd(i: SiteInfo): WithContext<WebSite> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": absoluteUrl("/#website"),
    name: i.name,
    url: i.url,
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID },
  };
}

/** The shop itself, on the Contact page: the same name, phone, email and address, plus opening hours. */
export function storeLd(i: SiteInfo): WithContext<Store> {
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": absoluteUrl("/contact#store"),
    name: i.name,
    url: i.url,
    image: i.logo,
    logo: i.logo,
    description: i.description,
    ...(i.email ? { email: i.email } : {}),
    ...(i.phone ? { telephone: i.phone.display } : i.whatsapp ? { telephone: i.whatsapp.display } : {}),
    address: postalAddress(i),
    areaServed: { "@type": "Country", name: i.address.countryName },
    openingHours: i.hours.schema,
    openingHoursSpecification: openingHours(i),
    currenciesAccepted: "NPR",
    ...(i.paymentMethods.length ? { paymentAccepted: i.paymentMethods.join(", ") } : {}),
    contactPoint: contactPoint(i),
    parentOrganization: { "@id": ORGANIZATION_ID },
    ...(i.socials.length ? { sameAs: i.socials.map((s) => s.url) } : {}),
  };
}
