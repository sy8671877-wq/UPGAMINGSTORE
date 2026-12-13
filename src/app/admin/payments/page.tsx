import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PaymentReview } from "@/components/admin/payment-review";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Table } from "@/components/admin/ui";
import { savePaymentMethodAction } from "@/app/actions/admin/payments";
import { Badge, EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime, mediaUrl } from "@/lib/utils";

export const metadata = { title: "Payment verification" };

export default async function PaymentsPage() {
  const user = await requireAdminPage(PERMISSIONS.PAYMENTS_VERIFY);
  const canSettings = hasPermission(user.permissions, PERMISSIONS.SETTINGS_MANAGE);
  const [queue, recent, methods] = await Promise.all([
    db.paymentRecord.findMany({
      where: { status: "SUBMITTED", order: { status: "PENDING_VERIFICATION" } },
      orderBy: { createdAt: "asc" },
      include: { screenshots: true, verifiedBy: { select: { name: true } }, order: { select: { id: true, orderNumber: true, customerName: true, customerPhone: true, totalPaisa: true, items: { select: { productName: true, packageName: true, quantity: true } } } } },
    }),
    db.paymentRecord.findMany({ where: { status: { not: "SUBMITTED" } }, orderBy: { updatedAt: "desc" }, take: 30, include: { order: { select: { id: true, orderNumber: true } }, verifiedBy: { select: { name: true } } } }),
    db.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  return (
    <div>
      <PageHeader title="Payment verification" description="Check each payment in your Fonepay merchant / bank app before approving. Nothing is approved automatically." />

      <h2 className="mb-3 text-lg font-semibold">Queue <span className="text-faint">({queue.length})</span></h2>
      {queue.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="size-6" />} title="All caught up" text="No payments waiting for verification." />
      ) : (
        <div className="space-y-6">
          {queue.map((p) => (
            <Panel key={p.id} title={<span className="flex flex-wrap items-center gap-2"><Link href={`/admin/orders/${p.order.id}`} className="font-mono text-neon-soft hover:underline">{p.order.orderNumber}</Link><span className="text-sm font-normal text-muted">{p.order.customerName} · {p.order.customerPhone}</span></span>}>
              <p className="mb-3 text-sm text-muted">{p.order.items.map((i) => `${i.productName} – ${i.packageName}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}</p>
              <PaymentReview payment={p} orderTotal={p.order.totalPaisa} orderId={p.order.id} canVerify />
            </Panel>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-10 text-lg font-semibold">Recently reviewed</h2>
      <Table>
        <thead><tr><th>Order</th><th>Amount</th><th>Reference</th><th>Result</th><th>Reviewed by</th><th>When</th></tr></thead>
        <tbody>
          {recent.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/admin/orders/${p.order.id}`} className="font-mono text-xs text-neon-soft">{p.order.orderNumber}</Link></td>
              <td>{formatNpr(p.amountPaisa)}</td>
              <td className="font-mono text-xs">{p.transactionReference}</td>
              <td><Badge tone={p.status === "APPROVED" ? "success" : "danger"}>{p.status}</Badge></td>
              <td>{p.verifiedBy?.name ?? "—"}</td>
              <td className="text-xs text-faint">{p.verifiedAt ? formatDateTime(p.verifiedAt) : ""}</td>
            </tr>
          ))}
          {recent.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-muted">No reviewed payments yet.</td></tr>}
        </tbody>
      </Table>

      {canSettings && (
        <section id="methods" className="mt-10">
          <h2 className="mb-1 text-lg font-semibold">Payment methods &amp; QR codes</h2>
          <p className="mb-4 text-sm text-muted">Upload your Fonepay merchant QR here. Customers see it after placing an order. These are manual methods: staff verify every payment.</p>
          <div className="grid gap-6 lg:grid-cols-2">
            {methods.map((m) => (
              <Panel key={m.id} title={<span className="flex items-center gap-2">{m.name} <Badge tone={m.isActive ? "success" : "neutral"}>{m.isActive ? "Active" : "Disabled"}</Badge></span>}>
                <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
                  <div>
                    {m.qrImageKey ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={mediaUrl(m.qrImageKey)!} alt={`${m.name} QR`} className="w-full rounded-lg border border-line bg-white p-1" />
                    ) : (
                      <div className="grid aspect-square place-items-center rounded-lg border border-dashed border-warning/50 p-2 text-center text-xs text-warning">No QR uploaded</div>
                    )}
                  </div>
                  <ActionForm action={savePaymentMethodAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <F label="Display name" name="name" defaultValue={m.name} required />
                    <div className="grid grid-cols-2 gap-3">
                      <F label="Account / merchant name" name="accountName" defaultValue={m.accountName} />
                      <F label="Merchant ID / phone" name="accountId" defaultValue={m.accountId} />
                    </div>
                    <F label="Instructions shown at checkout" name="instructions" type="textarea" rows={2} defaultValue={m.instructions} />
                    <label className="block space-y-1.5"><span className="text-xs font-medium text-muted">{m.qrImageKey ? "Replace QR image" : "Upload QR image"}</span><input type="file" name="qr" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-coal-3 file:px-3 file:py-2 file:text-fg" /></label>
                    <div className="flex items-center gap-6"><Check name="isActive" label="Active" defaultChecked={m.isActive} /><F label="Sort" name="sortOrder" type="number" defaultValue={m.sortOrder} className="w-24" /></div>
                  </ActionForm>
                </div>
              </Panel>
            ))}
            <Panel title="Add another manual method">
              <p className="mb-3 text-xs text-muted">e.g. a bank transfer or another wallet QR. Payments are still verified manually.</p>
              <ActionForm action={savePaymentMethodAction} submitLabel="Add method" resetOnSuccess>
                <F label="Display name" name="name" required placeholder="e.g. Bank transfer" />
                <F label="Code" name="code" placeholder="bank_transfer" hint="Lowercase identifier, cannot be changed later." />
                <div className="grid grid-cols-2 gap-3"><F label="Account name" name="accountName" /><F label="Account no. / ID" name="accountId" /></div>
                <F label="Instructions" name="instructions" type="textarea" rows={2} />
                <label className="block space-y-1.5"><span className="text-xs font-medium text-muted">QR image (optional)</span><input type="file" name="qr" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-coal-3 file:px-3 file:py-2 file:text-fg" /></label>
                <Check name="isActive" label="Active" defaultChecked />
              </ActionForm>
            </Panel>
          </div>
        </section>
      )}
    </div>
  );
}
