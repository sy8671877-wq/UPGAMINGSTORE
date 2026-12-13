import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { getFinancialSummary, getProductSales, parseRange } from "@/server/reports/service";
import { PageHeader, Panel, StatCard, Table } from "@/components/admin/ui";
import { StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Overview" };

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const user = await requireAdminPage();
  const { denied } = await searchParams;
  const canMoney = hasPermission(user.permissions, PERMISSIONS.REPORTS_VIEW);
  const allTime = { from: new Date(0), to: new Date(Date.now() + 86400_000) };
  const today = parseRange(undefined, undefined, 1);
  const month = parseRange(undefined, undefined, 30);
  const [totals, todaySum, monthSum, counts, customers, best, recentPayments, qrMissing] = await Promise.all([
    canMoney ? getFinancialSummary(allTime) : null,
    canMoney ? getFinancialSummary(today) : null,
    canMoney ? getFinancialSummary(month) : null,
    db.order.groupBy({ by: ["status"], _count: true }),
    db.user.count({ where: { role: { name: "customer" } } }),
    canMoney ? getProductSales(month) : [],
    db.paymentRecord.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { order: { select: { id: true, orderNumber: true, customerName: true, status: true } } } }),
    db.paymentMethod.count({ where: { isActive: true, qrImageKey: null } }),
  ]);
  const c = (s: string[]) => counts.filter((x) => s.includes(x.status)).reduce((a, x) => a + x._count, 0);
  const totalOrders = counts.reduce((a, x) => a + x._count, 0);

  return (
    <div>
      <PageHeader title="Overview" description="Everything that needs your attention, at a glance." />
      {denied && <p className="mb-6 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">You don&apos;t have permission to open that page.</p>}
      {qrMissing > 0 && (
        <Link href="/admin/payments#methods" className="mb-6 flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
          <AlertTriangle className="size-5" /> Your Fonepay QR image is not uploaded yet. Customers can&apos;t pay until you add it → Payment verification → Payment methods.
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/admin/payments"><StatCard label="Pending verification" value={c(["PENDING_VERIFICATION"])} tone="warning" hint="Payments waiting for you" /></Link>
        <Link href="/admin/orders?status=PAID"><StatCard label="Paid — to deliver" value={c(["PAID", "PROCESSING"])} tone="neon" hint="Top-ups to send" /></Link>
        <Link href="/admin/orders?status=PENDING_PAYMENT"><StatCard label="Pending payment" value={c(["PENDING_PAYMENT"])} hint="Customer hasn't paid yet" /></Link>
        <Link href="/admin/orders?status=COMPLETED"><StatCard label="Completed orders" value={c(["COMPLETED"])} tone="success" /></Link>
        {totals && <StatCard label="Total revenue (verified)" value={formatNpr(totals.netRevenue)} hint={`Gross ${formatNpr(totals.grossRevenue)} · refunds ${formatNpr(totals.refunds)}`} />}
        {todaySum && <StatCard label="Today's revenue" value={formatNpr(todaySum.netRevenue)} hint={`${todaySum.verifiedOrders} verified orders`} />}
        {monthSum && <StatCard label="Last 30 days — est. profit" value={formatNpr(monthSum.netProfit)} hint="Revenue − cost − refunds − expenses" />}
        <StatCard label="Total orders / customers" value={`${totalOrders} / ${customers}`} />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Recent payment submissions" actions={<Link href="/admin/payments" className="text-xs text-neon-soft">Open queue →</Link>}>
          {recentPayments.length === 0 ? (
            <p className="text-sm text-muted">No payments yet.</p>
          ) : (
            <Table className="border-0 bg-transparent">
              <thead><tr><th>Order</th><th>Customer</th><th>Amount</th><th>Ref</th><th>Status</th><th>When</th></tr></thead>
              <tbody>
                {recentPayments.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/admin/orders/${p.order.id}`} className="font-mono text-xs text-neon-soft">{p.order.orderNumber}</Link></td>
                    <td>{p.order.customerName}</td>
                    <td>{formatNpr(p.amountPaisa)}</td>
                    <td className="font-mono text-xs">{p.transactionReference}</td>
                    <td><StatusBadge status={p.order.status} /></td>
                    <td className="text-xs text-faint">{formatDateTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        {canMoney && (
          <Panel title="Best sellers — last 30 days" actions={<Link href="/admin/reports" className="text-xs text-neon-soft">Reports →</Link>}>
            {best.length === 0 ? (
              <p className="text-sm text-muted">No verified sales yet.</p>
            ) : (
              <ul className="space-y-3">
                {best.slice(0, 6).map((b) => (
                  <li key={b.productName + b.packageName} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0"><span className="block truncate font-medium">{b.productName}</span><span className="text-xs text-faint">{b.packageName} · {b.quantity} sold</span></span>
                    <span className="font-semibold">{formatNpr(b.revenue)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
