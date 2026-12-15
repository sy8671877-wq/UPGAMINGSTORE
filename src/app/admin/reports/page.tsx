import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { getFinancialSummary, getOrderSales, getPaymentRecords, getProductSales, getRefundRecords, getSalesSeries, parseRange, type Granularity } from "@/server/reports/service";
import { F, PageHeader, Panel, Sel, StatCard, Table } from "@/components/admin/ui";
import { Badge, StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; g?: string }> }) {
  await requireAdminPage(PERMISSIONS.REPORTS_VIEW);
  const sp = await searchParams;
  const range = parseRange(sp.from, sp.to, 30);
  const g: Granularity = sp.g === "week" || sp.g === "month" ? sp.g : "day";
  const [summary, series, products, orders, payments, refunds] = await Promise.all([
    getFinancialSummary(range),
    getSalesSeries(range, g),
    getProductSales(range),
    getOrderSales(range),
    getPaymentRecords(range),
    getRefundRecords(range),
  ]);
  const max = Math.max(1, ...series.map((s) => s.revenue));
  const exp = (type: string) => `/api/admin/reports/export?${new URLSearchParams({ type, from: range.fromStr, to: range.toStr, g })}`;
  const quick = (days: number) => {
    const r = parseRange(undefined, undefined, days);
    return `/admin/reports?from=${r.fromStr}&to=${r.toStr}&g=${days > 120 ? "month" : days > 31 ? "week" : "day"}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Financial reports" description="Revenue counts only payments verified by staff. Pending payments are never revenue." />
      <form className="flex flex-wrap items-end gap-2">
        <F label="From" name="from" type="date" defaultValue={range.fromStr} />
        <F label="To" name="to" type="date" defaultValue={range.toStr} />
        <Sel label="Group by" name="g" defaultValue={g} options={[["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]]} />
        <button className="h-11 rounded-xl bg-neon px-5 text-sm font-semibold text-white">Apply</button>
        <div className="flex gap-1 text-xs">
          {[[1, "Today"], [7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"]].map(([d, l]) => (
            <Link key={d} href={quick(d as number)} className="rounded-lg border border-line px-2.5 py-1.5 text-muted hover:text-fg">{l}</Link>
          ))}
        </div>
      </form>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Gross revenue (verified)" value={formatNpr(summary.grossRevenue)} hint={`${summary.verifiedOrders} orders · discounts given ${formatNpr(summary.discounts)}`} />
        <StatCard label="Refunds" value={formatNpr(summary.refunds)} hint={`${summary.refundCount} refunds`} tone={summary.refunds ? "danger" : undefined} />
        <StatCard label="Net revenue" value={formatNpr(summary.netRevenue)} hint="Gross − refunds" />
        <StatCard label="Product cost" value={formatNpr(summary.productCost)} hint="Purchase cost of sold packages" />
        <StatCard label="Gross profit (est.)" value={formatNpr(summary.grossProfit)} hint="Net revenue − product cost" tone="success" />
        <StatCard label="Recorded expenses" value={formatNpr(summary.expenses)} hint={`${summary.expenseCount} entries`} />
        <StatCard label="Net profit (est.)" value={formatNpr(summary.netProfit)} hint="Revenue − cost − refunds − expenses" tone={summary.netProfit >= 0 ? "neon" : "danger"} />
        <StatCard label="Pending (not revenue)" value={formatNpr(summary.pendingAmount)} hint={`${summary.pendingCount} unpaid / unverified orders`} tone="warning" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Wallet: money added" value={formatNpr(summary.wallet.added)} hint="Top-ups paid in this period (not revenue)" />
        <StatCard label="Wallet: spent on orders" value={formatNpr(summary.wallet.spent)} hint="Already counted in revenue above" />
        <StatCard label="Wallet: refunds & adjustments" value={formatNpr(summary.wallet.refundedToWallet + summary.wallet.adjustments - summary.wallet.topupRefunds)} hint={`Refunded in ${formatNpr(summary.wallet.refundedToWallet)} · top-ups refunded out ${formatNpr(summary.wallet.topupRefunds)} · adjustments ${formatNpr(summary.wallet.adjustments)}`} />
        <StatCard label="Wallet balances owed now" value={formatNpr(summary.wallet.owedNow)} hint={`${summary.wallet.holders} customers hold a balance. Keep at least this much available.`} tone="warning" />
      </div>
      <p className="text-xs text-faint">Profit figures are estimates: they use the purchase cost recorded on each package at the time of the order, and count costs of refunded orders as spent.</p>

      <Panel title={`Sales — ${g === "day" ? "daily" : g === "week" ? "weekly" : "monthly"}`} actions={<a href={exp("series")} className="flex items-center gap-1 text-xs text-neon-soft"><Download className="size-3.5" /> CSV</a>}>
        {series.length === 0 ? <p className="text-sm text-muted">No verified sales in this period.</p> : (
          <div className="space-y-2">
            {series.map((s) => (
              <div key={s.bucket} className="grid grid-cols-[90px_1fr_auto] items-center gap-3 text-sm">
                <span className="text-xs text-faint">{s.bucket}</span>
                <div className="h-6 rounded-md bg-coal-2" role="img" aria-label={`${s.bucket}: ${formatNpr(s.revenue)}`}>
                  <div className="h-full rounded-md bg-gradient-to-r from-violet to-neon" style={{ width: `${Math.max(2, (s.revenue / max) * 100)}%` }} />
                </div>
                <span className="w-44 text-right"><strong>{formatNpr(s.revenue)}</strong> <span className="text-xs text-faint">· {s.orders} ord.</span></span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Product-wise sales" actions={<a href={exp("products")} className="flex items-center gap-1 text-xs text-neon-soft"><Download className="size-3.5" /> CSV</a>}>
        <Table className="border-0 bg-transparent">
          <thead><tr><th>Product</th><th>Package</th><th>Qty</th><th>Revenue*</th><th>Cost</th><th>Profit</th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.productName + p.packageName}><td>{p.productName}</td><td className="text-muted">{p.packageName}</td><td>{p.quantity}</td><td>{formatNpr(p.revenue)}</td><td>{formatNpr(p.cost)}</td><td className="text-success">{formatNpr(p.profit)}</td></tr>
            ))}
            {products.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-muted">No data.</td></tr>}
          </tbody>
        </Table>
        <p className="mt-2 text-[11px] text-faint">*Line revenue before order-level coupon discounts.</p>
      </Panel>

      <Panel title="Order-wise sales" actions={<a href={exp("orders")} className="flex items-center gap-1 text-xs text-neon-soft"><Download className="size-3.5" /> CSV</a>}>
        <Table className="border-0 bg-transparent">
          <thead><tr><th>Order</th><th>Verified</th><th>Customer</th><th>Total</th><th>Cost</th><th>Refunded</th><th>Profit</th><th>Status</th></tr></thead>
          <tbody>
            {orders.slice(0, 100).map((o) => (
              <tr key={o.orderNumber}><td className="font-mono text-xs">{o.orderNumber}</td><td className="text-xs text-faint">{formatDateTime(o.verifiedAt)}</td><td>{o.customer}</td><td>{formatNpr(o.total)}</td><td>{formatNpr(o.cost)}</td><td>{o.refunded ? formatNpr(o.refunded) : "—"}</td><td>{formatNpr(o.profit)}</td><td><StatusBadge status={o.status} /></td></tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-muted">No data.</td></tr>}
          </tbody>
        </Table>
        {orders.length > 100 && <p className="mt-2 text-xs text-faint">Showing 100 of {orders.length}. Export CSV for all.</p>}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Payment verification records" actions={<a href={exp("payments")} className="flex items-center gap-1 text-xs text-neon-soft"><Download className="size-3.5" /> CSV</a>}>
          <Table className="border-0 bg-transparent">
            <thead><tr><th>Order</th><th>Amount</th><th>Ref</th><th>Status</th><th>By</th></tr></thead>
            <tbody>
              {payments.slice(0, 50).map((p) => (
                <tr key={p.id}><td className="font-mono text-xs">{p.order.orderNumber}</td><td>{formatNpr(p.amountPaisa)}</td><td className="font-mono text-xs">{p.transactionReference}</td><td><Badge tone={p.status === "APPROVED" ? "success" : p.status === "REJECTED" ? "danger" : "warning"}>{p.status}</Badge></td><td className="text-xs">{p.verifiedBy?.name ?? "—"}</td></tr>
              ))}
              {payments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted">No data.</td></tr>}
            </tbody>
          </Table>
        </Panel>
        <Panel title="Refund records" actions={<a href={exp("refunds")} className="flex items-center gap-1 text-xs text-neon-soft"><Download className="size-3.5" /> CSV</a>}>
          <Table className="border-0 bg-transparent">
            <thead><tr><th>Date</th><th>Order</th><th>Amount</th><th>Method</th><th>By</th></tr></thead>
            <tbody>
              {refunds.map((r) => (
                <tr key={r.id}><td className="text-xs text-faint">{formatDateTime(r.createdAt)}</td><td className="font-mono text-xs">{r.order.orderNumber}</td><td>{formatNpr(r.amountPaisa)}</td><td>{r.method}</td><td className="text-xs">{r.processedBy.name}</td></tr>
              ))}
              {refunds.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted">No refunds.</td></tr>}
            </tbody>
          </Table>
        </Panel>
      </div>
      <p className="text-sm"><a href={exp("expenses")} className="text-neon-soft">Download expenses CSV</a> · <a href={exp("summary")} className="text-neon-soft">Download summary CSV</a></p>
    </div>
  );
}
