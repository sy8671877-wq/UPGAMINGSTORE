import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { F, PageHeader, Panel, StatCard, Table } from "@/components/admin/ui";
import { generateResetLinkAction, setCustomerActiveAction } from "@/app/actions/admin/business";
import { Badge, StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdminPage(PERMISSIONS.CUSTOMERS_VIEW);
  const { id } = await params;
  const customer = await db.user.findUnique({ where: { id }, include: { role: true, orders: { orderBy: { createdAt: "desc" }, take: 100 } } });
  if (!customer) notFound();
  const spent = customer.orders.filter((o) => o.paymentVerifiedAt).reduce((s, o) => s + o.totalPaisa, 0);
  const canManage = hasPermission(user.permissions, PERMISSIONS.CUSTOMERS_MANAGE) && customer.role.name === "customer";
  return (
    <div className="space-y-6">
      <Link href="/admin/customers" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Customers</Link>
      <PageHeader title={customer.name} description={<>{customer.email} · {customer.phone} · {customer.isActive ? <Badge tone="success">active</Badge> : <Badge tone="danger">disabled</Badge>}</>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Orders" value={customer.orders.length} />
        <StatCard label="Verified spend" value={formatNpr(spent)} />
        <StatCard label="Joined" value={formatDateTime(customer.createdAt).split(",")[0]} />
        <StatCard label="Last login" value={customer.lastLoginAt ? formatDateTime(customer.lastLoginAt).split(",")[0] : "—"} />
      </div>
      <Panel title="Order history">
        <Table className="border-0 bg-transparent">
          <thead><tr><th>Order</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead>
          <tbody>
            {customer.orders.map((o) => (
              <tr key={o.id}><td><Link href={`/admin/orders/${o.id}`} className="font-mono text-xs text-neon-soft">{o.orderNumber}</Link></td><td>{formatNpr(o.totalPaisa)}</td><td><StatusBadge status={o.status} /></td><td className="text-xs text-faint">{formatDateTime(o.createdAt)}</td></tr>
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
          <Panel title="Password reset link">
            <p className="mb-3 text-sm text-muted">If email isn&apos;t set up, generate a one-time link and send it to the verified customer by WhatsApp/SMS.</p>
            <ActionForm action={generateResetLinkAction} submitLabel="Generate link" variant="secondary"><input type="hidden" name="id" value={customer.id} /></ActionForm>
          </Panel>
        </div>
      )}
    </div>
  );
}
