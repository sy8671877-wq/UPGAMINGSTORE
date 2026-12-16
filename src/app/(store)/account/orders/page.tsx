import Link from "next/link";
import { Package } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { CustomerOrderList } from "@/components/store/order-list";
import { EmptyState } from "@/components/ui/misc";
import { ORDER_STATUSES, STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import { cn } from "@/lib/utils";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "My Orders", path: "/account/orders", description: "All your {store} orders and their status.", noindex: true });
}

export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const user = await requireUser("/account/orders");
  const sp = await searchParams;
  const status = ORDER_STATUSES.includes(sp.status as OrderStatusValue) ? (sp.status as OrderStatusValue) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = { userId: user.id, ...(status ? { status } : {}) };
  const [orders, total] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 20, take: 20, include: { items: { select: { productName: true, packageName: true, quantity: true } } } }),
    db.order.count({ where }),
  ]);
  return (
    <div>
      <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href="/account/orders" className={chip(!status)}>All</Link>
        {ORDER_STATUSES.map((s) => (
          <Link key={s} href={`/account/orders?status=${s}`} className={chip(status === s)}>{STATUS_LABELS[s]}</Link>
        ))}
      </div>
      {orders.length ? <CustomerOrderList orders={orders} /> : <EmptyState icon={<Package className="size-6" />} title="No orders found" />}
      {total > page * 20 && (
        <Link href={`/account/orders?${new URLSearchParams({ ...(status ? { status } : {}), page: String(page + 1) })}`} className="mt-6 inline-block text-sm text-neon-soft">Older orders →</Link>
      )}
    </div>
  );
}

function chip(active: boolean) {
  return cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", active ? "border-neon bg-neon/15 text-fg" : "border-line text-muted hover:text-fg");
}
