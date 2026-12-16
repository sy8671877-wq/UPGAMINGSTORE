import Link from "next/link";
import { Package } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { CustomerOrderList } from "@/components/store/order-list";
import { EmptyState } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { formatNpr } from "@/lib/money";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "My Account", path: "/account", description: "Your {store} account overview.", noindex: true });
}

export default async function AccountPage() {
  const user = await requireUser();
  const [recent, counts, spent, me] = await Promise.all([
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5, include: { items: { select: { productName: true, packageName: true, quantity: true } } } }),
    db.order.groupBy({ by: ["status"], where: { userId: user.id }, _count: true }),
    db.order.aggregate({ where: { userId: user.id, kind: "PURCHASE", paymentVerifiedAt: { not: null } }, _sum: { totalPaisa: true } }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { walletBalancePaisa: true } }),
  ]);
  const count = (s: string[]) => counts.filter((c) => s.includes(c.status)).reduce((a, c) => a + c._count, 0);
  const stats = [
    ["Total orders", String(counts.reduce((a, c) => a + c._count, 0))],
    ["Awaiting payment / verification", String(count(["PENDING_PAYMENT", "PENDING_VERIFICATION"]))],
    ["In delivery", String(count(["PAID", "PROCESSING"]))],
    ["Total spent", formatNpr(spent._sum.totalPaisa ?? 0)],
    ["Wallet balance", formatNpr(me.walletBalancePaisa)],
  ];
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {stats.map(([l, v]) => (
          <div key={l} className="surface p-4">
            <p className="text-xs text-faint">{l}</p>
            <p className="mt-1 font-display text-xl font-bold">{v}</p>
          </div>
        ))}
      </div>
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Recent orders</h2>
          <Link href="/account/orders" className="text-sm text-neon-soft hover:text-fg">View all →</Link>
        </div>
        {recent.length ? (
          <CustomerOrderList orders={recent} />
        ) : (
          <EmptyState icon={<Package className="size-6" />} title="No orders yet" text="Your orders will appear here." action={<ButtonLink href="/games">Browse games</ButtonLink>} />
        )}
      </section>
    </div>
  );
}
