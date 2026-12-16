import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { F, PageHeader, Panel, StatCard, Table } from "@/components/admin/ui";
import { generateResetLinkAction, setCustomerActiveAction, setCustomerResellerAction } from "@/app/actions/admin/business";
import { adjustWalletAction } from "@/app/actions/admin/wallet";
import { Sel } from "@/components/admin/ui";
import { WALLET_TX_LABELS } from "@/domain/wallet";
import { Badge, StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdminPage(PERMISSIONS.CUSTOMERS_VIEW);
  const { id } = await params;
  const customer = await db.user.findUnique({ where: { id }, include: { role: true, orders: { orderBy: { createdAt: "desc" }, take: 100 } } });
  if (!customer) notFound();
  const spent = customer.orders.filter((o) => o.paymentVerifiedAt && o.kind === "PURCHASE").reduce((s, o) => s + o.totalPaisa, 0);
  const walletTx = await db.walletTransaction.findMany({ where: { userId: customer.id }, orderBy: { createdAt: "desc" }, take: 30, include: { order: { select: { id: true, orderNumber: true } }, actor: { select: { name: true } } } });
  const canWallet = hasPermission(user.permissions, PERMISSIONS.WALLET_MANAGE);
  const canManage = hasPermission(user.permissions, PERMISSIONS.CUSTOMERS_MANAGE) && customer.role.name === "customer";
  return (
    <div className="space-y-6">
      <Link href="/admin/customers" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Customers</Link>
      <PageHeader title={customer.name} description={<>{customer.email} · {customer.phone} · {customer.isActive ? <Badge tone="success">active</Badge> : <Badge tone="danger">disabled</Badge>}{customer.isReseller && <> <Badge tone="info">reseller</Badge></>}</>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Wallet balance" value={formatNpr(customer.walletBalancePaisa)} />
        <StatCard label="Orders" value={customer.orders.length} />
        <StatCard label="Verified spend" value={formatNpr(spent)} />
        <StatCard label="Joined" value={formatDateTime(customer.createdAt).split(",")[0]} />
        <StatCard label="Last login" value={customer.lastLoginAt ? formatDateTime(customer.lastLoginAt).split(",")[0] : "—"} />
      </div>
      <Panel title={`Wallet · ${formatNpr(customer.walletBalancePaisa)}`}>
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Table className="border-0 bg-transparent">
            <thead><tr><th>When</th><th>Type</th><th>Amount</th><th>Balance</th><th>Details</th></tr></thead>
            <tbody>
              {walletTx.map((t) => (
                <tr key={t.id}>
                  <td className="text-xs text-faint">{formatDateTime(t.createdAt)}</td>
                  <td>{WALLET_TX_LABELS[t.type] ?? t.type}</td>
                  <td className={t.amountPaisa > 0 ? "text-success" : ""}>{t.amountPaisa > 0 ? "+" : "−"}{formatNpr(Math.abs(t.amountPaisa))}</td>
                  <td>{formatNpr(t.balanceAfterPaisa)}</td>
                  <td className="text-xs text-muted">
                    {t.order && <Link href={`/admin/orders/${t.order.id}`} className="font-mono text-neon-soft">{t.order.orderNumber}</Link>} {t.note}
                    {t.actor && <span className="text-faint"> · by {t.actor.name}</span>}
                  </td>
                </tr>
              ))}
              {walletTx.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted">No wallet activity.</td></tr>}
            </tbody>
          </Table>
          {canWallet && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Adjust balance</h3>
              <p className="mb-3 text-xs text-muted">For compensation or corrections. To give money back for an order, use Refund on the order (choose “to wallet”). Every change is logged.</p>
              <ActionForm action={adjustWalletAction} submitLabel="Apply" confirm="Change this customer's wallet balance?">
                <input type="hidden" name="userId" value={customer.id} />
                <input type="hidden" name="nonce" value={crypto.randomUUID()} />
                <div className="grid grid-cols-2 gap-3">
                  <Sel label="Action" name="direction" options={[["credit", "Add money"], ["debit", "Remove money"]]} />
                  <F label="Amount (NPR)" name="amount" required placeholder="100" />
                </div>
                <F label="Reason" name="reason" required placeholder="e.g. Compensation for late delivery" />
              </ActionForm>
            </div>
          )}
        </div>
      </Panel>
      <Panel title="Order history">
        <Table className="border-0 bg-transparent">
          <thead><tr><th>Order</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead>
          <tbody>
            {customer.orders.map((o) => (
              <tr key={o.id}><td><Link href={`/admin/orders/${o.id}`} className="font-mono text-xs text-neon-soft">{o.orderNumber}</Link>{o.kind === "WALLET_TOPUP" && <Badge tone="info" className="ml-2">wallet top-up</Badge>}</td><td>{formatNpr(o.totalPaisa)}</td><td><StatusBadge status={o.status} /></td><td className="text-xs text-faint">{formatDateTime(o.createdAt)}</td></tr>
            ))}
            {customer.orders.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-muted">No orders.</td></tr>}
          </tbody>
        </Table>
      </Panel>
      {canManage && (
        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="Account access">
            {customer.isActive ? (
              <ActionForm action={setCustomerActiveAction} submitLabel="Disable account" variant="danger" confirm="Disable this account? They will be signed out.">
                <input type="hidden" name="id" value={customer.id} /><input type="hidden" name="active" value="false" />
                <F label="Reason (internal)" name="reason" />
              </ActionForm>
            ) : (
              <>
                {customer.disabledReason && <p className="mb-3 text-sm text-muted">Reason: {customer.disabledReason}</p>}
                <ActionForm action={setCustomerActiveAction} submitLabel="Re-enable account" variant="success">
                  <input type="hidden" name="id" value={customer.id} /><input type="hidden" name="active" value="true" />
                </ActionForm>
              </>
            )}
          </Panel>
          <Panel title="Reseller">
            {customer.isReseller ? (
              <>
                <p className="mb-3 text-sm text-muted">Reseller since {customer.resellerSince ? formatDateTime(customer.resellerSince).split(",")[0] : "—"}. They pay each package&apos;s reseller price and can use the Reseller API.</p>
                <ActionForm action={setCustomerResellerAction} submitLabel="Remove reseller" variant="danger" confirm="Remove reseller access? Their API keys stop working.">
                  <input type="hidden" name="id" value={customer.id} /><input type="hidden" name="reseller" value="false" />
                </ActionForm>
              </>
            ) : (
              <>
                <p className="mb-3 text-sm text-muted">Resellers see and pay the reseller price you set on each package (Products → package → Reseller price), and can use the Reseller API. Coupons don&apos;t apply to reseller prices.</p>
                <ActionForm action={setCustomerResellerAction} submitLabel="Make reseller" variant="success" confirm="Give this customer reseller prices?">
                  <input type="hidden" name="id" value={customer.id} /><input type="hidden" name="reseller" value="true" />
                </ActionForm>
              </>
            )}
          </Panel>
          <Panel title="Password reset link">
            <p className="mb-3 text-sm text-muted">If email isn&apos;t set up, generate a one-time link and send it to the verified customer by WhatsApp/SMS.</p>
            <ActionForm action={generateResetLinkAction} submitLabel="Generate link" variant="secondary"><input type="hidden" name="id" value={customer.id} /></ActionForm>
          </Panel>
        </div>
      )}
    </div>
  );
}
