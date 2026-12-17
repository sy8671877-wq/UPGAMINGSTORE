import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { allowedNextStatuses, MANUAL_STATUS_TARGETS, STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import type { FieldValue } from "@/domain/input-fields";
import { ActionForm } from "@/components/admin/action-form";
import { PaymentReview } from "@/components/admin/payment-review";
import { F, Panel, Sel } from "@/components/admin/ui";
import { addNoteAction, refundAction, updateOrderStatusAction } from "@/app/actions/admin/orders";
import { recheckGatewayPaymentAction, resolveGatewayReviewAction } from "@/app/actions/admin/payments";
import { Badge, StatusBadge } from "@/components/ui/misc";
import { formatNpr, paisaToNprString } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";
import { CopyButton } from "@/components/admin/copy-button";
import { SupplierOrderCard } from "@/components/admin/supplier-orders";
import { sendAutoDeliveryAction, switchOrderToAutoDeliveryAction } from "@/app/actions/admin/delivery";
import { isAutoDeliveryItem, isSwitchableToAutoItem, itemProvider, supplierNames } from "@/server/fulfillment/auto-delivery";

export const metadata = { title: "Order" };

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdminPage(PERMISSIONS.ORDERS_VIEW);
  const { id } = await params;
  const order = await db.order.findUnique({
    where: { id },
    include: {
      items: { include: { product: { select: { fulfillmentProvider: true, fulfillmentMode: true } }, package: { select: { supplierProvider: true } } } },
      supplierOrders: { orderBy: [{ orderItemId: "asc" }, { unitIndex: "asc" }, { attempt: "asc" }] },
      user: { select: { id: true, name: true } },
      payments: { orderBy: { createdAt: "desc" }, include: { screenshots: true, verifiedBy: { select: { name: true } } } },
      gatewayPayments: { orderBy: { createdAt: "desc" } },
      statusHistory: { orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } },
      notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } } } },
      refunds: { orderBy: { createdAt: "desc" }, include: { processedBy: { select: { name: true } } } },
    },
  });
  if (!order) notFound();
  const can = (p: (typeof PERMISSIONS)[keyof typeof PERMISSIONS]) => hasPermission(user.permissions, p);
  const status = order.status as OrderStatusValue;
  const nextOptions = allowedNextStatuses(status).filter((s) => MANUAL_STATUS_TARGETS.includes(s) && (s !== "PAID" || status === "PROCESSING"));
  const refunded = order.refunds.reduce((s, r) => s + r.amountPaisa, 0);
  const cost = order.items.reduce((s, i) => s + i.unitCostPaisa * i.quantity, 0);
  const canRefund = can(PERMISSIONS.REFUNDS_MANAGE) && ["PAID", "PROCESSING"].includes(status) && refunded < order.totalPaisa; // completed orders can't be refunded

  return (
    <div>
      <Link href="/admin/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Orders</Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold">{order.orderNumber}</h1>
        <CopyButton value={order.orderNumber} />
        <StatusBadge status={order.status} />
        {order.kind === "WALLET_TOPUP" && <Badge tone="info">Wallet top-up</Badge>}
        {order.paymentMethod === "wallet" && <Badge tone="neon">Paid from wallet</Badge>}
        <span className="text-sm text-faint">Placed {formatDateTime(order.createdAt)}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel title="Items & game details">
            <ul className="divide-y divide-line">
              {order.items.map((i) => (
                <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="font-semibold">{i.productName} — {i.packageName}</p>
                      <p className="text-xs text-faint">{formatNpr(i.unitPricePaisa)} × {i.quantity}{can(PERMISSIONS.REPORTS_VIEW) && <> · cost {formatNpr(i.unitCostPaisa * i.quantity)}</>} · {i.fulfillmentMode === "MANUAL" ? "Manual delivery" : "Automatic"}</p>
                    </div>
                    <span className="font-semibold">{formatNpr(i.lineTotalPaisa)}</span>
                  </div>
                  <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                    {(i.fieldValues as FieldValue[]).map((f) => (
                      <div key={f.key} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-coal-2 px-3 py-2">
                        <div className="min-w-0"><dt className="text-[11px] text-faint">{f.label}</dt><dd className="break-all font-mono text-sm font-semibold">{f.value}</dd></div>
                        <CopyButton value={f.value} />
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1 border-t border-line pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatNpr(order.subtotalPaisa)}</dd></div>
              {order.discountPaisa > 0 && <div className="flex justify-between text-success"><dt>Discount ({order.couponCode})</dt><dd>−{formatNpr(order.discountPaisa)}</dd></div>}
              <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{formatNpr(order.totalPaisa)}</dd></div>
              {refunded > 0 && <div className="flex justify-between text-danger"><dt>Refunded</dt><dd>−{formatNpr(refunded)}</dd></div>}
              {can(PERMISSIONS.REPORTS_VIEW) && <div className="flex justify-between text-xs text-faint"><dt>Product cost / est. margin</dt><dd>{formatNpr(cost)} / {formatNpr(order.totalPaisa - refunded - cost)}</dd></div>}
            </dl>
          </Panel>

          {(status === "PAID" || status === "PROCESSING") && order.items.some(isSwitchableToAutoItem) && can(PERMISSIONS.ORDERS_MANAGE) && (
            <Panel title="Deliver automatically instead?">
              <p className="mb-3 text-sm text-muted">
                This order was placed while {order.items.filter(isSwitchableToAutoItem).map((i) => i.productName).filter((n, idx, a) => a.indexOf(n) === idx).join(", ")} was still delivered manually.
                That product is now set to automatic delivery via <strong>{supplierNames(order.items.filter(isSwitchableToAutoItem).map(itemProvider))}</strong>, so you can send it there instead of topping it up by hand.
              </p>
              <p className="mb-3 text-xs text-warning">Only do this if nobody has topped it up by hand yet — otherwise the player gets it twice.</p>
              <ActionForm action={switchOrderToAutoDeliveryAction} submitLabel="Deliver automatically now" confirm="Nobody has topped up this order by hand yet, and you want it delivered automatically now?">
                <input type="hidden" name="orderId" value={order.id} />
              </ActionForm>
            </Panel>
          )}

          {order.items.some(isAutoDeliveryItem) && (
            <Panel title={`Automatic delivery (${supplierNames(order.items.filter(isAutoDeliveryItem).map(itemProvider))})`}>
              {(() => {
                const via = supplierNames(order.items.filter(isAutoDeliveryItem).map(itemProvider));
                const units = order.items.filter(isAutoDeliveryItem).reduce((n, i) => n + i.quantity, 0);
                const sentUnits = new Set(order.supplierOrders.map((s) => `${s.orderItemId}:${s.unitIndex}`)).size;
                const canSend = can(PERMISSIONS.ORDERS_MANAGE) && (status === "PAID" || status === "PROCESSING") && sentUnits < units;
                return (
                  <div className="space-y-3">
                    {order.supplierOrders.length === 0 && (
                      <p className="text-sm text-muted">
                        {status === "PENDING_PAYMENT" || status === "PENDING_VERIFICATION" ? `Will be sent to ${via} automatically once the payment is confirmed.` : `Nothing was sent to ${via} for this order.`}
                      </p>
                    )}
                    {order.supplierOrders.map((s) => (
                      <SupplierOrderCard key={s.id} s={s} canAct={can(PERMISSIONS.ORDERS_MANAGE)} orderProcessing={status === "PROCESSING"} />
                    ))}
                    {canSend && (
                      <ActionForm action={sendAutoDeliveryAction} submitLabel={sentUnits ? `Send the remaining items to ${via}` : `Send to ${via} now`} variant="secondary" confirm={`Send this order's automatic items to ${via} now?`}>
                        <input type="hidden" name="orderId" value={order.id} />
                      </ActionForm>
                    )}
                  </div>
                );
              })()}
            </Panel>
          )}

          {order.gatewayPayments.length > 0 && (
            <Panel title="Online payments (APINepal)">
              <ul className="space-y-3">
                {order.gatewayPayments.map((g) => (
                  <li key={g.id} className="rounded-xl border border-line bg-coal-2 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={g.status === "SUCCEEDED" ? (g.needsReview && !g.reviewedAt ? "warning" : "success") : g.status === "FAILED" ? "danger" : "neutral"}>
                          {g.status === "SUCCEEDED" ? (g.needsReview ? (g.reviewedAt ? "Paid · reviewed" : "Paid · needs review") : "Paid · confirmed") : g.status === "FAILED" ? "Failed / expired" : "Waiting for payment"}
                        </Badge>
                        {g.mode === "test" && <Badge tone="warning">TEST</Badge>}
                        <span className="font-semibold">{formatNpr(g.amountPaisa)}</span>
                      </span>
                      <span className="text-xs text-faint">{formatDateTime(g.createdAt)}</span>
                    </div>
                    <p className="mt-2 text-xs text-muted">APINepal ID <span className="font-mono text-fg">{g.providerPaymentId}</span> · ref <span className="font-mono">{g.identifier}</span>{g.paidAt && <> · paid {formatDateTime(g.paidAt)}</>}{g.lastCheckedAt && <> · last checked {formatDateTime(g.lastCheckedAt)}</>}</p>
                    {g.reviewReason && <p className="mt-2 text-xs text-warning">{g.reviewReason}</p>}
                    {can(PERMISSIONS.PAYMENTS_VERIFY) && g.status !== "SUCCEEDED" && (
                      <div className="mt-3">
                        <ActionForm action={recheckGatewayPaymentAction} submitLabel="Re-check with APINepal" pendingText="Checking…" variant="secondary" inline>
                          <input type="hidden" name="gatewayPaymentId" value={g.id} />
                        </ActionForm>
                      </div>
                    )}
                    {can(PERMISSIONS.PAYMENTS_VERIFY) && g.needsReview && !g.reviewedAt && (
                      <div className="mt-3">
                        <ActionForm action={resolveGatewayReviewAction} submitLabel="Mark as handled">
                          <input type="hidden" name="gatewayPaymentId" value={g.id} />
                          <F label="What did you do?" name="note" required placeholder="e.g. Refunded in APINepal (ref …)" />
                        </ActionForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Payment submissions">
            {order.payments.length === 0 ? (
              <p className="text-sm text-muted">No payment recorded yet.</p>
            ) : (
              <div className="space-y-4">
                {order.payments.map((p) => <PaymentReview key={p.id} payment={p} orderTotal={order.totalPaisa} orderId={order.id} canVerify={can(PERMISSIONS.PAYMENTS_VERIFY)} />)}
              </div>
            )}
          </Panel>

          <Panel title="Status history">
            <ol className="space-y-3 border-l border-line pl-5">
              {order.statusHistory.map((h) => (
                <li key={h.id} className="relative text-sm">
                  <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full bg-neon" />
                  <p className="font-semibold">{h.fromStatus && h.fromStatus !== h.toStatus ? `${STATUS_LABELS[h.fromStatus as OrderStatusValue]} → ` : ""}{STATUS_LABELS[h.toStatus as OrderStatusValue]} {!h.customerVisible && <Badge>internal</Badge>}</p>
                  {h.note && <p className="text-muted">{h.note}</p>}
                  <p className="text-xs text-faint">{formatDateTime(h.createdAt)} · {h.actor?.name ?? "Customer / system"}</p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Customer">
            <p className="font-semibold">{order.customerName}</p>
            <p className="text-sm text-muted">{order.customerEmail}</p>
            <p className="text-sm text-muted">{order.customerPhone}</p>
            <p className="mt-2 text-xs text-faint">{order.user ? <Link href={`/admin/customers/${order.user.id}`} className="text-neon-soft">Registered customer →</Link> : "Guest checkout"}</p>
            {order.customerNote && <p className="mt-3 rounded-lg border border-line bg-coal-2 p-3 text-sm"><span className="block text-[11px] text-faint">Customer note</span>{order.customerNote}</p>}
          </Panel>

          {can(PERMISSIONS.ORDERS_MANAGE) && nextOptions.length > 0 && order.kind === "PURCHASE" && (
            <Panel title="Update delivery status" className="border-neon/30">
              {status === "PAID" && <p className="mb-3 text-xs text-muted">Payment verified. Deliver the top-up outside the website, then mark it Processing / Completed.</p>}
              <ActionForm action={updateOrderStatusAction} submitLabel="Update status">
                <input type="hidden" name="orderId" value={order.id} />
                <Sel label="New status" name="status" defaultValue="" options={[["", "Choose new status…"], ...nextOptions.map((s) => [s, STATUS_LABELS[s]] as [string, string])]} />
                <F label="Message to customer (optional, visible on their order page)" name="customerNote" type="textarea" rows={2} placeholder="e.g. 257 diamonds delivered. Enjoy! / Gift code: XXXX-XXXX" />
                <F label="Internal note (optional, staff only)" name="internalNote" type="textarea" rows={2} />
              </ActionForm>
            </Panel>
          )}

          {can(PERMISSIONS.ORDERS_MANAGE) && (
            <Panel title="Notes">
              <ActionForm action={addNoteAction} submitLabel="Add note" resetOnSuccess>
                <input type="hidden" name="orderId" value={order.id} />
                <F label="Note" name="body" type="textarea" rows={2} required />
                <Sel label="Visibility" name="visibility" options={[["INTERNAL", "Internal (staff only)"], ["CUSTOMER", "Customer can see"]]} />
              </ActionForm>
              <ul className="mt-5 space-y-3">
                {order.notes.map((n) => (
                  <li key={n.id} className={`rounded-lg border p-3 text-sm ${n.visibility === "CUSTOMER" ? "border-info/30 bg-info/5" : "border-line bg-coal-2"}`}>
                    <p className="whitespace-pre-line break-words">{n.body}</p>
                    <p className="mt-1.5 text-[11px] text-faint">{n.visibility === "CUSTOMER" ? "Customer-visible" : "Internal"} · {n.author?.name ?? "System"} · {formatDateTime(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {(canRefund || order.refunds.length > 0) && (
            <Panel title="Refunds">
              {order.refunds.map((r) => (
                <div key={r.id} className="mb-3 rounded-lg border border-line bg-coal-2 p-3 text-sm">
                  <p className="font-semibold">{formatNpr(r.amountPaisa)} via {r.method}{r.reference && <span className="font-mono text-xs"> · {r.reference}</span>}</p>
                  <p className="text-muted">{r.reason}</p>
                  <p className="text-[11px] text-faint">{r.processedBy.name} · {formatDateTime(r.createdAt)}</p>
                </div>
              ))}
              {canRefund && (
                <>
                  <p className="mb-3 text-xs text-muted">
                    {order.kind === "WALLET_TOPUP"
                      ? "Send the money back to the customer first (bank / Fonepay), then record it here. The amount is taken out of their wallet, so it only works while they still have it."
                      : order.userId
                        ? "Choose “Customer's wallet” to give the money back as wallet balance instantly. For bank/Fonepay refunds, send the money first, then record it here. A full refund marks the order Refunded."
                        : "Send the money back to the customer first (bank / wallet), then record it here. A full refund marks the order Refunded."}
                  </p>
                  <ActionForm action={refundAction} submitLabel="Record refund" variant="danger" confirm="Record this refund? This affects reports.">
                    <input type="hidden" name="orderId" value={order.id} />
                    <div className="grid grid-cols-2 gap-3">
                      <F label="Amount (NPR)" name="amount" defaultValue={paisaToNprString(order.totalPaisa - refunded)} required />
                      {order.userId && order.kind === "PURCHASE" ? (
                        <Sel label="Refund to" name="refundTo" options={[["wallet", "Customer's wallet (instant)"], ["other", "Bank / Fonepay / other"]]} />
                      ) : (
                        <input type="hidden" name="refundTo" value="other" />
                      )}
                    </div>
                    <F label="Method (if not wallet)" name="method" placeholder="e.g. Fonepay / bank" />
                    <F label="Reference (optional)" name="reference" />
                    <F label="Reason" name="reason" required />
                  </ActionForm>
                </>
              )}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
