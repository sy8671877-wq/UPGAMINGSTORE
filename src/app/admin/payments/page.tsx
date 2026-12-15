import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { PaymentReview } from "@/components/admin/payment-review";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Table } from "@/components/admin/ui";
import { recheckGatewayPaymentAction, resolveGatewayReviewAction, savePaymentMethodAction } from "@/app/actions/admin/payments";
import { describeApiNepalSetup } from "@/server/payments/apinepal";
import { env } from "@/server/env";
import { Badge, EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime, mediaUrl } from "@/lib/utils";

export const metadata = { title: "Payment verification" };

export default async function PaymentsPage() {
  const user = await requireAdminPage(PERMISSIONS.PAYMENTS_VERIFY);
  const canSettings = hasPermission(user.permissions, PERMISSIONS.SETTINGS_MANAGE);
  const [queue, recent, methods, flagged, online] = await Promise.all([
    db.paymentRecord.findMany({
      where: { status: "SUBMITTED", order: { status: "PENDING_VERIFICATION" } },
      orderBy: { createdAt: "asc" },
      include: { screenshots: true, verifiedBy: { select: { name: true } }, order: { select: { id: true, orderNumber: true, customerName: true, customerPhone: true, totalPaisa: true, items: { select: { productName: true, packageName: true, quantity: true } } } } },
    }),
    db.paymentRecord.findMany({ where: { status: { not: "SUBMITTED" } }, orderBy: { updatedAt: "desc" }, take: 30, include: { order: { select: { id: true, orderNumber: true } }, verifiedBy: { select: { name: true } } } }),
    db.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }),
    db.gatewayPayment.findMany({ where: { needsReview: true, reviewedAt: null }, orderBy: { createdAt: "asc" }, include: { order: { select: { id: true, orderNumber: true, customerName: true, status: true } } } }),
    db.gatewayPayment.findMany({ orderBy: { createdAt: "desc" }, take: 20, include: { order: { select: { id: true, orderNumber: true } } } }),
  ]);
  const setup = describeApiNepalSetup();
  const webhookUrl = `${env.appUrl}/api/webhooks/apinepal`;

  return (
    <div>
      <PageHeader title="Payment verification" description="Manual QR payments: check each one in your Fonepay merchant / bank app before approving — screenshots are never approved automatically. Online payments through APINepal are confirmed automatically after the site verifies them with APINepal." />

      {flagged.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-lg font-semibold text-warning">Online payments needing attention <span className="text-faint">({flagged.length})</span></h2>
          <div className="space-y-4">
            {flagged.map((g) => (
              <Panel key={g.id} className="border-warning/40" title={<span className="flex flex-wrap items-center gap-2"><Link href={`/admin/orders/${g.order.id}`} className="font-mono text-neon-soft hover:underline">{g.order.orderNumber}</Link><span className="text-sm font-normal text-muted">{g.order.customerName} · {formatNpr(g.amountPaisa)} · {g.mode === "test" ? "TEST" : "LIVE"}</span></span>}>
                <p className="mb-3 text-sm text-warning">{g.reviewReason}</p>
                <p className="mb-3 text-xs text-muted">The customer&apos;s money was received by APINepal (payment <span className="font-mono">{g.providerPaymentId}</span>) but the order was not updated automatically. Refund it from your APINepal dashboard, or apply it to the order by hand, then mark it handled.</p>
                <ActionForm action={resolveGatewayReviewAction} submitLabel="Mark as handled">
                  <input type="hidden" name="gatewayPaymentId" value={g.id} />
                  <F label="What did you do?" name="note" required placeholder="e.g. Refunded in APINepal (ref …) / Re-opened order and delivered" />
                </ActionForm>
              </Panel>
            ))}
          </div>
        </section>
      )}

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

      <h2 className="mb-3 mt-10 text-lg font-semibold">Recent online payments (APINepal)</h2>
      <Table>
        <thead><tr><th>Order</th><th>Amount</th><th>APINepal ID</th><th>Status</th><th>Mode</th><th>Created</th><th></th></tr></thead>
        <tbody>
          {online.map((g) => (
            <tr key={g.id}>
              <td><Link href={`/admin/orders/${g.order.id}`} className="font-mono text-xs text-neon-soft">{g.order.orderNumber}</Link></td>
              <td>{formatNpr(g.amountPaisa)}</td>
              <td className="font-mono text-xs">{g.providerPaymentId}</td>
              <td><Badge tone={g.status === "SUCCEEDED" ? (g.needsReview && !g.reviewedAt ? "warning" : "success") : g.status === "FAILED" ? "danger" : "neutral"}>{g.status === "SUCCEEDED" && g.needsReview ? (g.reviewedAt ? "Reviewed" : "Needs review") : g.status.toLowerCase()}</Badge></td>
              <td className="text-xs">{g.mode === "test" ? <span className="text-warning">TEST</span> : "Live"}</td>
              <td className="text-xs text-faint">{formatDateTime(g.createdAt)}</td>
              <td>
                {g.status !== "SUCCEEDED" && (
                  <ActionForm action={recheckGatewayPaymentAction} submitLabel="Re-check" pendingText="Checking…" variant="secondary" inline>
                    <input type="hidden" name="gatewayPaymentId" value={g.id} />
                  </ActionForm>
                )}
              </td>
            </tr>
          ))}
          {online.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-muted">No online payments yet.</td></tr>}
        </tbody>
      </Table>

      {canSettings && (
        <section id="methods" className="mt-10">
          <h2 className="mb-1 text-lg font-semibold">Payment methods &amp; QR codes</h2>
          <p className="mb-4 text-sm text-muted">Upload your Fonepay merchant QR here. Customers see it after placing an order. These are manual methods: staff verify every payment.</p>
          <div className="grid gap-6 lg:grid-cols-2">
            {methods.filter((m) => m.provider === "apinepal").map((m) => (
              <Panel key={m.id} className="lg:col-span-2" title={<span className="flex flex-wrap items-center gap-2">{m.name} <Badge tone={m.isActive && setup.configured ? "success" : "neutral"}>{m.isActive ? (setup.configured ? "Active" : "Active — keys missing") : "Disabled"}</Badge>{setup.mode === "test" && <Badge tone="warning">TEST MODE</Badge>}</span>}>
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-3 text-sm">
                    <p className="text-muted">Automatic online payments via <strong className="text-fg">APINepal</strong> (Fonepay QR, eSewa, Khalti). Customers pay on APINepal&apos;s secure page and the order becomes Paid automatically once the site has verified the payment and amount with APINepal.</p>
                    <ul className="space-y-1.5">
                      <li>{setup.configured ? "✅" : "❌"} Secret key {setup.configured ? `configured (${setup.mode} mode)` : "not configured"}</li>
                      <li>{setup.webhookSecretSet ? "✅" : "⚠️"} Webhook secret {setup.webhookSecretSet ? "configured" : "not set — payments are still confirmed when customers return or press “Check again”, but instant notifications need it"}</li>
                    </ul>
                    {setup.problems.map((p) => <p key={p} className="rounded-lg border border-danger/30 bg-danger/10 p-2 text-xs text-danger">{p}</p>)}
                    <div className="rounded-lg border border-line bg-coal-2 p-3 text-xs">
                      <p className="text-muted">Webhook (IPN) URL to paste in APINepal → Developers → Webhooks:</p>
                      <p className="mt-1 break-all font-mono text-fg">{webhookUrl}</p>
                      {!webhookUrl.startsWith("https://") && <p className="mt-1 text-warning">Webhooks need your live https:// domain (set APP_URL). On this computer, payments are confirmed by status checks instead.</p>}
                    </div>
                    <p className="text-xs text-faint">Keys are read from the server&apos;s .env file (APINEPAL_SECRET_KEY, APINEPAL_WEBHOOK_SECRET) and are never stored in the database or shown here.</p>
                  </div>
                  <ActionForm action={savePaymentMethodAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <F label="Display name" name="name" defaultValue={m.name} required />
                    <F label="Text shown at checkout" name="instructions" type="textarea" rows={2} defaultValue={m.instructions} />
                    <div className="flex items-center gap-6"><Check name="isActive" label="Offer online payment to customers" defaultChecked={m.isActive} /><F label="Sort" name="sortOrder" type="number" defaultValue={m.sortOrder} className="w-24" /></div>
                  </ActionForm>
                </div>
              </Panel>
            ))}
            {methods.filter((m) => m.provider === "wallet").map((m) => (
              <Panel key={m.id} className="lg:col-span-2" title={<span className="flex items-center gap-2">{m.name} <Badge tone={m.isActive ? "success" : "neutral"}>{m.isActive ? "Active" : "Disabled"}</Badge></span>}>
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-2 text-sm text-muted">
                    <p>Signed-in customers add money to their <strong className="text-fg">wallet</strong> (paid online or by QR, verified like any order) and then pay orders from it instantly.</p>
                    <p>Top-ups are not revenue until the money is spent. Refunds can go back into the wallet. Adjust a customer&apos;s balance from their page in Customers.</p>
                    <p className="text-xs text-faint">Turning it off stops new top-ups and wallet payments. Existing balances stay and are kept safe.</p>
                  </div>
                  <ActionForm action={savePaymentMethodAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <F label="Display name" name="name" defaultValue={m.name} required />
                    <F label="Text shown at checkout" name="instructions" type="textarea" rows={2} defaultValue={m.instructions} />
                    <div className="flex items-center gap-6"><Check name="isActive" label="Offer the wallet to customers" defaultChecked={m.isActive} /><F label="Sort" name="sortOrder" type="number" defaultValue={m.sortOrder} className="w-24" /></div>
                  </ActionForm>
                </div>
              </Panel>
            ))}
            {methods.filter((m) => m.provider !== "apinepal" && m.provider !== "wallet").map((m) => (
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
