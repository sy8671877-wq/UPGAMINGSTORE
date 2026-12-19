import { Header } from "@/components/store/header";
import { Footer } from "@/components/store/footer";
import { MobileTabBar } from "@/components/store/mobile-tab-bar";
import { getCurrentUser } from "@/server/auth/session";
import { isStaff } from "@/server/auth/guards";
import { getSettings } from "@/server/settings";
import { listCategories } from "@/server/catalog/queries";
import { db } from "@/server/db";
import { getPaymentWording } from "@/server/payments/wording";
import type { Organization, WebSite } from "schema-dts";
import { JsonLd } from "@/components/json-ld";
import { getSiteInfo } from "@/server/site-info";
import { organizationLd, websiteLd } from "@/server/structured-data";
import { getRecentDeliveries } from "@/server/orders/recent-deliveries";
import { RecentDeliveries } from "@/components/store/recent-deliveries";
import { InAppBrowserBanner } from "@/components/store/in-app-browser";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [user, settings, categories, wording, info] = await Promise.all([getCurrentUser(), getSettings(), listCategories(), getPaymentWording(), getSiteInfo()]);
  const recent = settings.homepage.recentDeliveries ? await getRecentDeliveries() : [];
  const walletPaisa = user ? ((await db.user.findUnique({ where: { id: user.id }, select: { walletBalancePaisa: true } }))?.walletBalancePaisa ?? 0) : 0;
  return (
    <div className="flex min-h-dvh flex-col">
      <JsonLd<Organization> data={organizationLd(info)} />
      <JsonLd<WebSite> data={websiteLd(info)} />
      <InAppBrowserBanner />
      {settings.homepage.announcement && (
        <div className="bg-neon px-4 py-2 text-center text-xs font-semibold text-ink sm:text-sm">
          {settings.homepage.announcement}
        </div>
      )}
      {/* Header and the "Recently delivered" strip stay on screen together while the page scrolls. */}
      <div className="sticky top-0 z-40 bg-ink/80 backdrop-blur-xl">
        <Header storeName={settings.store.storeName} user={user ? { name: user.name, isStaff: isStaff(user), walletPaisa } : null} />
        {settings.homepage.recentDeliveries && <RecentDeliveries initial={recent} />}
      </div>
      <main className="flex-1">{children}</main>
      <Footer info={info} categories={categories.map((c) => ({ name: c.name, slug: c.slug }))} paymentNote={wording.footer} />
      <MobileTabBar signedIn={!!user} />
    </div>
  );
}
