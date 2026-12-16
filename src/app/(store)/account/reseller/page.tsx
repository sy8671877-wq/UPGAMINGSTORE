import Link from "next/link";
import { redirect } from "next/navigation";
import { BadgePercent } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { Card, EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "Reseller", path: "/account/reseller", description: "Your {store} reseller prices.", noindex: true });
}

/** Reseller-only price list. Prices are read from the database on the server, the same ones checkout charges. */
export default async function ResellerPage() {
  const user = await requireUser("/account/reseller");
  if (!user.isReseller) redirect("/account");
  const [me, products] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { resellerSince: true, walletBalancePaisa: true } }),
    db.product.findMany({
      where: { status: "ACTIVE", packages: { some: { isActive: true } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        packages: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { pricePaisa: "asc" }], select: { id: true, name: true, pricePaisa: true, resellerPricePaisa: true } },
      },
    }),
  ]);

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-[var(--radius-card)] border border-neon/40 bg-gradient-to-br from-neon/25 via-coal-2 to-coal p-6 shadow-glow sm:p-8">
        <BadgePercent className="absolute -right-6 -top-6 size-40 text-neon/10" aria-hidden />
        <p className="eyebrow">Reseller account</p>
        <h2 className="mt-2 text-2xl font-bold">Your reseller prices</h2>
        <p className="mt-2 max-w-xl text-sm text-muted">
          These prices apply automatically when you buy while signed in — pay with your wallet or by QR. Coupons don&apos;t apply to reseller prices.
          {me.resellerSince && <> Reseller since {formatDateTime(me.resellerSince).split(",")[0]}.</>}
        </p>
        <p className="mt-3 text-sm">Wallet: <strong>{formatNpr(me.walletBalancePaisa)}</strong> · <Link href="/account/wallet" className="font-semibold text-neon-soft hover:text-fg">Add money →</Link></p>
      </section>

      {products.length === 0 ? (
        <EmptyState title="No products yet" />
      ) : (
        <div className="space-y-4" data-testid="reseller-prices">
          {products.map((p) => (
            <Card key={p.id}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-semibold">{p.name}</h3>
                <Link href={`/products/${p.slug}`} className="text-sm font-semibold text-neon-soft hover:text-fg">Buy →</Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-faint"><th className="py-1.5 pr-3 font-medium">Package</th><th className="py-1.5 pr-3 font-medium">Normal</th><th className="py-1.5 pr-3 font-medium">Your price</th><th className="py-1.5 font-medium">You save</th></tr>
                  </thead>
                  <tbody>
                    {p.packages.map((pkg) => {
                      const yours = pkg.resellerPricePaisa ?? pkg.pricePaisa;
                      const save = pkg.pricePaisa - yours;
                      return (
                        <tr key={pkg.id} className="border-t border-line">
                          <td className="py-2 pr-3">{pkg.name}</td>
                          <td className="py-2 pr-3 text-muted">{formatNpr(pkg.pricePaisa)}</td>
                          <td className="py-2 pr-3 font-semibold text-neon-soft">{formatNpr(yours)}</td>
                          <td className="py-2 text-xs">{save > 0 ? <span className="text-success">{formatNpr(save)}</span> : <span className="text-faint">—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
