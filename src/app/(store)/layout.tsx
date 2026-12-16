import { Header } from "@/components/store/header";
import { Footer } from "@/components/store/footer";
import { MobileTabBar } from "@/components/store/mobile-tab-bar";
import { getCurrentUser } from "@/server/auth/session";
import { isStaff } from "@/server/auth/guards";
import { getSettings } from "@/server/settings";
import { listCategories } from "@/server/catalog/queries";
import { db } from "@/server/db";
import { getPaymentWording } from "@/server/payments/wording";
import type { Organization, WebSite, WithContext } from "schema-dts";
import { JsonLd } from "@/components/json-ld";
import { absoluteUrl } from "@/server/seo";
import type { Settings } from "@/server/settings";

const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());

/** Company details from the store settings; phone, email and social links only when they are filled in. */
function organizationLd(s: Settings): WithContext<Organization> {
  const { contact, social, store } = s;
  const email = contact.supportEmail.trim();
  const phone = contact.supportPhone.trim();
  const sameAs = Object.values(social).filter(isUrl);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": absoluteUrl("/#organization"),
    name: store.companyName,
    alternateName: store.storeName,
    url: absoluteUrl("/"),
    logo: absoluteUrl("/logo-512.png"),
    address: { "@type": "PostalAddress", addressLocality: "Kathmandu", addressCountry: "NP" },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      availableLanguage: ["en", "ne"],
      hoursAvailable: {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        opens: "09:00",
        closes: "22:00",
      },
      ...(email ? { email } : {}),
      ...(phone ? { telephone: phone } : {}),
    },
    ...(email ? { email } : {}),
    ...(phone ? { telephone: phone } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

function websiteLd(s: Settings): WithContext<WebSite> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": absoluteUrl("/#website"),
    name: s.store.storeName,
    url: absoluteUrl("/"),
    inLanguage: "en",
    publisher: { "@id": absoluteUrl("/#organization") },
  };
}

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [user, settings, categories, wording] = await Promise.all([getCurrentUser(), getSettings(), listCategories(), getPaymentWording()]);
  const walletPaisa = user ? ((await db.user.findUnique({ where: { id: user.id }, select: { walletBalancePaisa: true } }))?.walletBalancePaisa ?? 0) : 0;
  return (
    <div className="flex min-h-dvh flex-col">
      <JsonLd<Organization> data={organizationLd(settings)} />
      <JsonLd<WebSite> data={websiteLd(settings)} />
      {settings.homepage.announcement && (
        <div className="bg-neon px-4 py-2 text-center text-xs font-semibold text-ink sm:text-sm">
          {settings.homepage.announcement}
        </div>
      )}
      <Header storeName={settings.store.storeName} user={user ? { name: user.name, isStaff: isStaff(user), walletPaisa } : null} />
      <main className="flex-1">{children}</main>
      <Footer settings={settings} categories={categories.map((c) => ({ name: c.name, slug: c.slug }))} paymentNote={wording.footer} />
      <MobileTabBar signedIn={!!user} />
    </div>
  );
}
