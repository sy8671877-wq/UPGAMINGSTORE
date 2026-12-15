import { Header } from "@/components/store/header";
import { Footer } from "@/components/store/footer";
import { MobileTabBar } from "@/components/store/mobile-tab-bar";
import { getCurrentUser } from "@/server/auth/session";
import { isStaff } from "@/server/auth/guards";
import { getSettings } from "@/server/settings";
import { listCategories } from "@/server/catalog/queries";
import { db } from "@/server/db";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [user, settings, categories] = await Promise.all([getCurrentUser(), getSettings(), listCategories()]);
  const walletPaisa = user ? ((await db.user.findUnique({ where: { id: user.id }, select: { walletBalancePaisa: true } }))?.walletBalancePaisa ?? 0) : 0;
  return (
    <div className="flex min-h-dvh flex-col">
      {settings.homepage.announcement && (
        <div className="bg-gradient-to-r from-violet-deep via-violet to-neon px-4 py-2 text-center text-xs font-semibold text-white sm:text-sm">
          {settings.homepage.announcement}
        </div>
      )}
      <Header storeName={settings.store.storeName} user={user ? { name: user.name, isStaff: isStaff(user), walletPaisa } : null} />
      <main className="flex-1">{children}</main>
      <Footer settings={settings} categories={categories.map((c) => ({ name: c.name, slug: c.slug }))} />
      <MobileTabBar signedIn={!!user} />
    </div>
  );
}
