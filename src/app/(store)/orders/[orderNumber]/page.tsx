import { SITE_FACTS } from "@/server/site-info";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Copy, Lock, MessageSquare, Star } from "lucide-react";
import { getCustomerOrder } from "@/server/orders/queries";
import { canAccessOrder, isOrderCustomer } from "@/server/orders/access";
import { reviewable, reviewDisplayName } from "@/server/reviews/service";
import { ReviewForm, Stars } from "@/components/store/reviews";
import { getCurrentUser } from "@/server/auth/session";
import { getSettings } from "@/server/settings";
import { db } from "@/server/db";
import { cancelOrderAction } from "@/app/actions/orders";
import { OrderTimeline } from "@/components/store/order-timeline";
import { DeliveryStatus } from "@/components/store/delivery-status";
import { PayFromWallet } from "@/components/store/wallet-forms";
import { isWalletEnabled } from "@/server/wallet/service";
import { PaymentForm } from "./payment-form";
import { OnlinePayButton, OnlinePaymentWatcher } from "./online-payment";
import { getGatewayAvailability } from "@/server/payments/gateway";
import { Card, StatusBadge } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { formatNpr } from "@/lib/money";
import { formatDateTime, mediaUrl } from "@/lib/utils";
import { STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import type { FieldValue } from "@/domain/input-fields";

type Props = { params: Promise<{ orderNumber: string }>; searchParams: Promise<{ placed?: string; online?: string }> };

export const metadata = { title: "Order", robots: { index: false } };

export default async function OrderPage({ params, searchParams }: Props) {
  const { orderNumber } = await params;
  const { placed, online } = await searchParams;
  const [order, user] = await Promise.all([getCustomerOrder(orderNumber.toUpperCase()), getCurrentUser()]);
  if (!order) notFound();
  if (!(await canAccessOrder(order, user))) {
    return (
      <div className="container-x max-w-lg py-16 text-center">
        <Lock className="mx-auto size-10 text-neon-soft" />
        <h1 className="mt-4 text-2xl font-bold">Verify it&apos;s you</h1>
        <p className="mt-2 text-muted">To view this order, sign in or look it up with the email or phone used at checkout.</p>
        <div className="mt-6 flex justify-center gap-3">
          <ButtonLink href={`/track?order=${order.orderNumber}`}>Look up order</ButtonLink>
          <ButtonLink href={`/login?next=/orders/${order.orderNumber}`} variant="secondary">Sign in</ButtonLink>
        </div>
      </div>
    );
  }

  const methodSelect = { name: true, qrImageKey: true, accountName: true, accountId: true, instructions: true, isManual: true, isActive: true } as const;
  const isTopup = order.kind === "WALLET_TOPUP";
  const canReview = reviewable(order) && (await isOrderCustomer(order, user));
  const walletEligible = !isTopup && order.status === "PENDING_PAYMENT" && !!user && order.userId === user.id;
  const [settings, orderMethod, gateway, gatewayPayments, wallet] = await Promise.all([
    getSettings(),
    db.paymentMethod.findUnique({ where: { code: order.paymentMethod }, select: methodSelect }),
    getGatewayAvailability(),
    db.gatewayPayment.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" }, take: 5, select: { status: true, createdAt: true } }),
    walletEligible && user
      ? isWalletEnabled().then(async (on) => (on ? db.user.findUniqueOrThrow({ where: { id: user.id }, select: { walletBalancePaisa: true } }) : null))
      : null,
  ]);
  // The manual QR is always offered as a fallback, even when the order was placed for online payment.
  const method =
    orderMethod?.isManual && orderMethod.isActive
      ? orderMethod
      : await db.paymentMethod.findFirst({ where: { isManual: true, isActive: true }, orderBy: { sortOrder: "asc" }, select: methodSelect });
  const openOnlinePayment = gatewayPayments.some((g) => g.status === "PENDING" && Date.now() - g.createdAt.getTime() < 60 * 60 * 1000);
  const lastOnlineFailed = gatewayPayments[0]?.status === "FAILED";
  const status = order.status as OrderStatusValue;
  const lastRejected = order.payments.find((p) => p.status === "REJECTED");
  const qr = mediaUrl(method?.qrImageKey);

  const manualPayment = (
    <>
        {lastRejected && (
          <p className="mt-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
            Your previous payment proof was not accepted: {lastRejected.rejectionReason}. Please submit a new one.
          </p>
        )}
        <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
          <div className="text-center">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={`${method?.name ?? "Payment"} QR code`} className="mx-auto w-full max-w-[220px] rounded-xl border border-line bg-white p-2" />
            ) : (
              <div className="grid aspect-square place-items-center rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">
                The payment QR is being updated. Please contact support to pay.
              </div>
            )}
            {method?.accountName && <p className="mt-3 text-sm font-semibold">{method.accountName}</p>}
            {method?.accountId && <p className="font-mono text-xs text-muted">{method.accountId}</p>}
          </div>
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-coal-2 p-4">
              <p className="text-xs uppercase tracking-widest text-faint">Pay exactly</p>
              <p className="mt-1 font-display text-3xl font-bold neon-text">{formatNpr(order.totalPaisa)}</p>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Copy className="size-3" /> Add <strong className="font-mono text-fg">{order.orderNumber}</strong> in the payment remarks if your app allows.</p>
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
              <li>Open your bank or wallet app and scan the {method?.name ?? "QR"}.</li>
              <li>Pay the exact amount shown above.</li>
              <li>Take a screenshot of the successful payment.</li>
              <li>Upload it below with the transaction ID.</li>
            </ol>
            {settings.checkout.paymentInstructions && <p className="text-xs text-faint">{settings.checkout.paymentInstructions}</p>}
            <p className="flex items-center gap-1.5 text-xs text-warning"><Clock className="size-3.5" /> Please pay within {settings.checkout.paymentWindowHours} hours, or the order may be cancelled.</p>
          </div>
        </div>
        <div className="mt-8 border-t border-line pt-6">
          <PaymentForm orderNumber={order.orderNumber} />
        </div>
    </>
  );

  return (
    <div className="container-x py-10 sm:py-14">
      {placed && (
        <div className="mb-8 flex items-start gap-4 rounded-[var(--radius-card)] border border-success/30 bg-success/5 p-5 sm:p-6">
          <CheckCircle2 className="size-7 shrink-0 text-success" />
          <div>
            <h2 className="text-lg font-semibold">{isTopup ? "Almost done: pay to add the money" : "Order placed successfully!"}</h2>
            <p className="mt-1 text-sm text-muted">
              {isTopup ? (
                <>Pay <strong className="text-fg">{formatNpr(order.totalPaisa)}</strong> below. It is added to your wallet as soon as the payment is confirmed.</>
              ) : (
                <>
                  Your order number is <strong className="font-mono text-fg">{order.orderNumber}</strong>. Save it to track your order.{" "}
                  {status === "PENDING_PAYMENT" ? "Complete your payment below to continue." : "It is paid, and delivery has started."}
                </>
              )}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">{isTopup ? "Wallet top-up" : "Order"}</p>
          <h1 className="font-mono text-2xl font-bold sm:text-3xl">{order.orderNumber}</h1>
          <p className="mt-1 text-sm text-faint">Placed {formatDateTime(order.createdAt)}</p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {["PENDING_VERIFICATION", "PAID", "PROCESSING", "COMPLETED"].includes(status) ? (
        <div className="mt-8">
          <DeliveryStatus
            status={status}
            topup={isTopup ? { amountPaisa: order.totalPaisa } : null}
            automatic={order.items.length > 0 && order.items.every((i) => i.fulfillmentMode === "AUTOMATIC")}
            deliveringSince={[...order.statusHistory].reverse().find((h) => h.toStatus === "PAID")?.createdAt ?? null}
            completedAt={order.completedAt}
            deliveryNote={order.deliveryNote}
            items={order.items}
            paymentRef={order.payments[0]?.transactionReference ?? null}
            supportHours={SITE_FACTS.hours.text}
          />
        </div>
      ) : (
        <Card className="mt-8">
          <OrderTimeline status={order.status} />
        </Card>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-8">
          {canReview && (
            <section data-testid="review-card">
            <Card className="border-amber-400/30">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Star className="size-5 fill-amber-400 text-amber-400" /> {order.review ? "Your review" : "How was your order?"}</h2>
              {order.review ? (
                <div className="mt-3">
                  <Stars value={order.review.rating} className="text-xl" />
                  {order.review.comment && <p className="mt-2 whitespace-pre-line break-words text-sm text-muted">{order.review.comment}</p>}
                  <p className="mt-2 text-xs text-faint">Thank you for your review!</p>
                </div>
              ) : (
                <div className="mt-4">
                  <ReviewForm orderNumber={order.orderNumber} displayName={reviewDisplayName(order.customerName)} />
                </div>
              )}
            </Card>
            </section>
          )}
          {status === "PENDING_PAYMENT" && (
            <Card className="border-neon/40 shadow-glow">
              <h2 className="text-xl font-semibold">Complete your payment</h2>
              {wallet && (
                <div className="mt-5">
                  <PayFromWallet orderNumber={order.orderNumber} totalPaisa={order.totalPaisa} balancePaisa={wallet.walletBalancePaisa} />
                  <p className="mt-5 text-xs uppercase tracking-widest text-faint">Or pay another way</p>
                </div>
              )}
              {gateway && (
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl border border-line bg-coal-2 p-4">
                    <p className="text-xs uppercase tracking-widest text-faint">Amount to pay</p>
                    <p className="mt-1 font-display text-3xl font-bold neon-text">{formatNpr(order.totalPaisa)}</p>
                    <p className="mt-2 text-sm text-muted">Pay instantly with any bank app (Fonepay QR), eSewa or Khalti. Your payment is confirmed automatically — no screenshot needed.</p>
                    {gateway.mode === "test" && <p className="mt-2 text-xs font-semibold text-warning">TEST MODE — payments are simulated, no real money moves.</p>}
                    {!gateway.returnsToStore && (
                      <p className="mt-2 text-xs text-warning">
                        This store is running on a private address, so the payment page cannot send you back automatically. After paying, come back to this page and press “Check again”.
                      </p>
                    )}
                  </div>
                  {lastOnlineFailed && !online && <p className="text-sm text-warning">Your last online payment was not completed. You can try again.</p>}
                  {(online || openOnlinePayment) && <OnlinePaymentWatcher orderNumber={order.orderNumber} autoStart={!!online} />}
                  <OnlinePayButton orderNumber={order.orderNumber} label={`Pay ${formatNpr(order.totalPaisa)} online`} />
                </div>
              )}
              {method && gateway ? (
                <details className="group mt-6 rounded-xl border border-line">
                  <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-muted hover:text-fg">
                    Prefer to scan our QR and upload a screenshot instead? <span className="text-neon-soft group-open:hidden">Show</span>
                  </summary>
                  <div className="border-t border-line p-4">
                    {manualPayment}
                  </div>
                </details>
              ) : method ? (
                manualPayment
              ) : !gateway ? (
                <p className="mt-4 text-sm text-muted">Payment options are being updated. Please contact support to complete your order.</p>
              ) : null}
            </Card>
          )}

          {order.notes.length > 0 && (
            <Card>
              <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageSquare className="size-5 text-neon-soft" /> Messages from our team</h2>
              <ul className="mt-4 space-y-3">
                {order.notes.map((n) => (
                  <li key={n.id} className="rounded-xl border border-line bg-coal-2 p-4">
                    <p className="whitespace-pre-line break-words text-sm">{n.body}</p>
                    <p className="mt-2 text-xs text-faint">{formatDateTime(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="text-lg font-semibold">Status history</h2>
            <ol className="mt-4 space-y-4 border-l border-line pl-5">
              {order.statusHistory.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full bg-neon shadow-glow-sm" />
                  <p className="text-sm font-semibold">{STATUS_LABELS[h.toStatus as OrderStatusValue]}</p>
                  {h.note && <p className="text-sm text-muted">{h.note}</p>}
                  <p className="text-xs text-faint">{formatDateTime(h.createdAt)}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card>
            <h2 className="text-lg font-semibold">{isTopup ? "Top-up" : "Items"}</h2>
            <ul className="mt-4 space-y-4">
              {isTopup && (
                <li className="flex justify-between gap-3 text-sm">
                  <span className="font-medium">Add money to UP Wallet</span>
                  <span className="font-semibold">{formatNpr(order.totalPaisa)}</span>
                </li>
              )}
              {order.items.map((i) => (
                <li key={i.id} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{i.productName}</span>
                    <span className="font-semibold">{formatNpr(i.lineTotalPaisa)}</span>
                  </div>
                  <p className="text-muted">{i.packageName} × {i.quantity}</p>
                  {(i.fieldValues as FieldValue[]).map((f) => (
                    <p key={f.key} className="text-xs text-faint">{f.label}: <span className="font-mono text-fg/80">{f.value}</span></p>
                  ))}
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatNpr(order.subtotalPaisa)}</dd></div>
              {order.discountPaisa > 0 && <div className="flex justify-between text-success"><dt>Discount {order.couponCode && `(${order.couponCode})`}</dt><dd>−{formatNpr(order.discountPaisa)}</dd></div>}
              <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{formatNpr(order.totalPaisa)}</dd></div>
              {order.refunds.length > 0 && (
                <div className="flex justify-between text-muted"><dt>Refunded</dt><dd>{formatNpr(order.refunds.reduce((s, r) => s + r.amountPaisa, 0))}</dd></div>
              )}
            </dl>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Customer</h2>
            <p className="mt-3 text-sm">{order.customerName}</p>
            <p className="text-sm text-muted">{order.customerEmail}</p>
            <p className="text-sm text-muted">{order.customerPhone}</p>
          </Card>
          {status === "PENDING_PAYMENT" && (
            <form action={cancelOrderAction}>
              <input type="hidden" name="orderNumber" value={order.orderNumber} />
              <button className="w-full rounded-xl border border-line py-3 text-sm text-muted transition hover:border-danger/50 hover:text-danger">Cancel this order</button>
            </form>
          )}
          <p className="text-center text-xs text-faint">
            Need help? <Link href="/contact" className="text-neon-soft hover:text-fg">Contact support</Link> with your order number.
          </p>
        </aside>
      </div>
    </div>
  );
}
