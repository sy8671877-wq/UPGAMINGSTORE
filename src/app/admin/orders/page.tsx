import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ORDER_STATUSES, STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import { F, PageHeader, Pagination, Table } from "@/components/admin/ui";
import { ActionForm } from "@/components/admin/action-form";
import { cancelStaleOrdersAction } from "@/app/actions/admin/orders";
import { Badge, StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { cn, formatDateTime } from "@/lib/utils";

export const metadata = { title: "Orders" };
const PER = 25;

export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  await requireAdminPage(PERMISSIONS.ORDERS_VIEW);
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const status = ORDER_STATUSES.includes(sp.status as OrderStatusValue) ? (sp.status as OrderStatusValue) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.OrderWhereInput = {
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { orderNumber: { contains: q, mode: "insensitive" } },
            { customerEmail: { contains: q, mode: "insensitive" } },
            { customerName: { contains: q, mode: "insensitive" } },
            { customerPhone: { contains: q } },
            { payments: { some: { transactionReference: { contains: q, mode: "insensitive" } } } },
            { items: { some: { fieldValues: { array_contains: [{ value: q }] } } } },
          ],
        }
      : {}),
  };
  const [orders, total, counts] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER, include: { items: { select: { productName: true, packageName: true, quantity: true } } } }),
    db.order.count({ where }),
    db.order.groupBy({ by: ["status"], _count: true }),
  ]);
  const href = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ q: q || undefined, status, ...p }).filter(([, v]) => v) as [string, string][]).toString();
    return `/admin/orders${s ? `?${s}` : ""}`;
  };
  return (
    <div>
      <PageHeader title="Orders" description="Search, filter and manage every order." />
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={href({ status: undefined, page: undefined })} className={chip(!status)}>All</Link>
        {ORDER_STATUSES.map((s) => {
          const n = counts.find((c) => c.status === s)?._count ?? 0;
          return <Link key={s} href={href({ status: s, page: undefined })} className={chip(status === s)}>{STATUS_LABELS[s]} <span className="opacity-60">{n}</span></Link>;
        })}
      </div>
      <form className="mb-4 flex gap-2" action="/admin/orders">
        {status && <input type="hidden" name="status" value={status} />}
        <input name="q" defaultValue={q} placeholder="Order no., email, name, phone, transaction ref or exact Player ID" className="h-10 flex-1 rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none" />
        <button className="h-10 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold">Search</button>
      </form>
      <Table>
        <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td><Link href={`/admin/orders/${o.id}`} className="font-mono text-xs font-semibold text-neon-soft hover:underline">{o.orderNumber}</Link></td>
              <td><span className="block">{o.customerName}</span><span className="text-xs text-faint">{o.customerEmail}</span></td>
              <td className="max-w-xs truncate text-xs text-muted">{o.kind === "WALLET_TOPUP" && <Badge tone="info">wallet top-up</Badge>}{o.items.map((i) => `${i.productName} – ${i.packageName}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}</td>
              <td className="font-semibold">{formatNpr(o.totalPaisa)}</td>
              <td><StatusBadge status={o.status} /></td>
              <td className="whitespace-nowrap text-xs text-faint">{formatDateTime(o.createdAt)}</td>
            </tr>
          ))}
          {orders.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-muted">No orders match.</td></tr>}
        </tbody>
      </Table>
      <Pagination page={page} total={total} perPage={PER} href={(p) => href({ page: String(p) })} />
      <details className="surface mt-8 p-5">
        <summary className="cursor-pointer text-sm font-semibold">Housekeeping: cancel unpaid orders</summary>
        <p className="mt-2 text-sm text-muted">Cancels orders still in &quot;Pending Payment&quot; after the given hours and returns their reserved stock and coupon uses. Orders with a submitted payment are never touched. This also runs automatically every 10 minutes for orders unpaid for more than 48 hours.</p>
        <div className="mt-4"><ActionForm action={cancelStaleOrdersAction} inline submitLabel="Cancel unpaid orders" variant="danger" confirm="Cancel all unpaid orders older than this?"><F label="Older than (hours)" name="hours" type="number" defaultValue={48} min={1} /></ActionForm></div>
      </details>
    </div>
  );
}

function chip(active: boolean) {
  return cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", active ? "border-neon bg-neon/15 text-fg" : "border-line text-muted hover:text-fg");
}
