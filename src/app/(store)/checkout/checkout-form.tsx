"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, Lock, QrCode, ShoppingCart, TicketPercent, Wallet } from "lucide-react";
import { cart, useCart } from "@/components/store/cart-store";
import { useQuote } from "@/components/store/use-quote";
import { placeOrderAction } from "@/app/actions/checkout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";

type Method = { code: string; name: string; instructions: string | null; isWallet?: boolean };

export function CheckoutForm({
  user,
  methods,
  orderInstructions,
  walletBalancePaisa = 0,
}: {
  user: { name: string; email: string; phone: string } | null;
  methods: Method[];
  orderInstructions: string;
  walletBalancePaisa?: number;
}) {
  const router = useRouter();
  const items = useCart();
  const [mounted, setMounted] = useState(false);
  const [form, setForm] = useState({ customerName: user?.name ?? "", customerEmail: user?.email ?? "", customerPhone: user?.phone ?? "", customerNote: "" });
  // Start with the wallet when it has money in it, otherwise the first non-wallet method.
  const [method, setMethod] = useState((walletBalancePaisa > 0 ? methods.find((m) => m.isWallet) : methods.find((m) => !m.isWallet))?.code ?? methods[0]?.code ?? "");
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState("");
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKey = useRef<string>("");
  const submitted = useRef(false);

  useEffect(() => {
    setMounted(true);
    idempotencyKey.current = crypto.randomUUID();
  }, []);

  const { quote, error: quoteError, loading } = useQuote(items, coupon, form.customerEmail);
  const walletSelected = !!methods.find((m) => m.code === method)?.isWallet;
  const walletShort = walletSelected && !!quote && quote.totalPaisa > walletBalancePaisa;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitted.current) return; // hard guard against double submission
    submitted.current = true;
    setSubmitting(true);
    setMessage(null);
    const res = await placeOrderAction({
      idempotencyKey: idempotencyKey.current,
      ...form,
      paymentMethod: method,
      couponCode: coupon,
      agree,
      items: items.map((i) => ({ packageId: i.packageId, quantity: i.quantity, fields: i.fields })),
    }).catch(() => ({ ok: false as const, message: "Network error. Please check your connection and try again." }));
    if (res.ok) {
      cart.clear();
      router.replace(`/orders/${res.orderNumber}?placed=1`);
      return;
    }
    setErrors("errors" in res && res.errors ? res.errors : {});
    setMessage(res.message);
    setSubmitting(false);
    submitted.current = false;
  }

  if (!mounted) return <div className="mt-10 h-64 animate-pulse rounded-2xl bg-coal" />;
  if (items.length === 0)
    return (
      <div className="mt-10">
        <EmptyState icon={<ShoppingCart className="size-6" />} title="Your cart is empty" action={<ButtonLink href="/games">Browse games</ButtonLink>} />
      </div>
    );

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <form onSubmit={onSubmit} className="mt-10 grid gap-8 lg:grid-cols-[1fr_400px]" noValidate>
      <div className="space-y-6">
        <section className="surface p-5 sm:p-6">
          <h2 className="mb-5 text-lg font-semibold">{user ? "Your details" : "Contact details"}</h2>
          {user && (
            <p className="mb-4 text-sm text-muted">
              Ordering as <strong className="text-fg">{user.name}</strong> ({user.email}). Updates go to your account.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {!user && (<>
            <Field label="Full name" htmlFor="customerName" required error={errors.customerName} className="sm:col-span-2">
              <Input id="customerName" autoComplete="name" value={form.customerName} onChange={set("customerName")} aria-invalid={!!errors.customerName} />
            </Field>
            <Field label="Email" htmlFor="customerEmail" required error={errors.customerEmail} hint="Order updates are linked to this email.">
              <Input id="customerEmail" type="email" autoComplete="email" value={form.customerEmail} onChange={set("customerEmail")} aria-invalid={!!errors.customerEmail} />
            </Field>
            <Field label="Phone number" htmlFor="customerPhone" required error={errors.customerPhone} hint="e.g. 98XXXXXXXX">
              <Input id="customerPhone" type="tel" autoComplete="tel" value={form.customerPhone} onChange={set("customerPhone")} aria-invalid={!!errors.customerPhone} />
            </Field>
            </>)}
            <Field label="Note for our team (optional)" htmlFor="customerNote" error={errors.customerNote} className="sm:col-span-2">
              <Textarea id="customerNote" rows={2} maxLength={500} value={form.customerNote} onChange={set("customerNote")} />
            </Field>
          </div>
        </section>

        <section className="surface p-5 sm:p-6">
          <h2 className="mb-5 text-lg font-semibold">Payment method</h2>
          {methods.length === 0 ? (
            <p className="text-sm text-danger">No payment methods are available right now. Please contact support.</p>
          ) : (
            <div role="radiogroup" className="grid gap-3">
              {methods.map((m) => (
                <label key={m.code} className={cn("flex cursor-pointer items-start gap-4 rounded-xl border p-4 transition", method === m.code ? "border-neon bg-neon/10" : "border-line bg-coal-2 hover:border-line-strong")}>
                  <input type="radio" name="paymentMethod" value={m.code} checked={method === m.code} onChange={() => setMethod(m.code)} className="sr-only" />
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-coal-3 text-neon-soft">{m.isWallet ? <Wallet className="size-5" /> : <QrCode className="size-5" />}</span>
                  <span className="flex-1">
                    <span className="block font-semibold">{m.name}</span>
                    {m.isWallet ? (
                      <span className="mt-0.5 block text-sm text-muted">
                        Balance <strong className="text-fg">{formatNpr(walletBalancePaisa)}</strong> · paid instantly, no screenshot.
                        {quote && quote.totalPaisa > walletBalancePaisa && (
                          <> <Link href="/account/wallet" className="font-semibold text-neon-soft hover:text-fg">Add money →</Link></>
                        )}
                      </span>
                    ) : (
                      <span className="mt-0.5 block text-sm text-muted">{m.instructions ?? "Pay by scanning the QR after placing your order."}</span>
                    )}
                  </span>
                  {method === m.code && <Check className="size-5 text-neon-soft" />}
                </label>
              ))}
            </div>
          )}
          {errors.paymentMethod && <p className="mt-2 text-xs text-danger">{errors.paymentMethod}</p>}
          <p className="mt-4 text-xs text-faint">
            {walletSelected
              ? "The amount is taken from your wallet as soon as you place the order, and delivery starts right away."
              : "You'll see the payment options and exact amount on the next page. Your order is confirmed once your payment is verified."}
          </p>
          {walletShort && <p className="mt-2 text-sm text-warning">Your wallet balance is not enough for this order. Add money or choose another payment method.</p>}
        </section>
      </div>

      <aside className="surface h-fit space-y-5 p-5 sm:p-6 lg:sticky lg:top-24">
        <h2 className="text-lg font-semibold">Order summary</h2>
        {quoteError && <p className="text-sm text-danger">{quoteError}</p>}
        <ul className="space-y-3 text-sm">
          {items.map((item, i) => {
            const line = quote?.lines[i];
            return (
              <li key={item.lineId} className="flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{line?.productName ?? item.productName}</p>
                  <p className="text-xs text-muted">{line?.packageName || item.packageName} × {item.quantity}</p>
                  {line?.fieldValues.map((f) => (
                    <p key={f.key} className="text-xs text-faint">{f.label}: <span className="font-mono text-fg/80">{f.value}</span></p>
                  ))}
                  {line?.error && <p className="mt-1 flex items-center gap-1 text-xs text-danger"><AlertTriangle className="size-3" />{line.error}</p>}
                </div>
                <span className="shrink-0 font-semibold">{line ? formatNpr(line.lineTotalPaisa) : "…"}</span>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-line pt-4">
          <label htmlFor="coupon" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><TicketPercent className="size-4 text-neon-soft" /> Coupon code</label>
          <div className="flex gap-2">
            <Input id="coupon" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} placeholder="Enter code" className="font-mono uppercase" />
            {coupon ? (
              <Button type="button" variant="secondary" onClick={() => { setCoupon(""); setCouponInput(""); }}>Remove</Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setCoupon(couponInput.trim())} disabled={!couponInput.trim()}>Apply</Button>
            )}
          </div>
          {coupon && quote?.couponError && <p className="mt-1.5 text-xs text-danger">{quote.couponError}</p>}
          {coupon && quote?.coupon && <p className="mt-1.5 text-xs text-success">Coupon {quote.coupon.code} applied.</p>}
        </div>

        <dl className="space-y-2 border-t border-line pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{quote ? formatNpr(quote.subtotalPaisa) : "…"}</dd></div>
          {!!quote?.discountPaisa && <div className="flex justify-between text-success"><dt>Discount</dt><dd>−{formatNpr(quote.discountPaisa)}</dd></div>}
          <div className="flex items-end justify-between pt-2">
            <dt className="font-semibold">Total payable</dt>
            <dd className="font-display text-2xl font-bold">{quote ? formatNpr(quote.totalPaisa) : <Loader2 className="size-5 animate-spin" />}</dd>
          </div>
        </dl>

        {orderInstructions && <p className="rounded-xl border border-warning/25 bg-warning/5 p-3 text-xs text-warning">{orderInstructions}</p>}

        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[#a855f7]" />
          <span>
            I confirm my game details are correct and I agree to the <Link href="/terms" target="_blank" className="text-neon-soft underline">Terms</Link> and <Link href="/refund-policy" target="_blank" className="text-neon-soft underline">Refund Policy</Link>.
          </span>
        </label>
        {errors.agree && <p className="-mt-3 text-xs text-danger">{errors.agree}</p>}

        {message && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{message}</p>}

        <Button type="submit" size="lg" className="w-full" disabled={submitting || loading || !quote?.valid || (!!coupon && !quote?.coupon) || !method || walletShort}>
          {submitting ? <><Loader2 className="size-4 animate-spin" /> Placing order…</> : <><Lock className="size-4" /> {walletSelected ? "Pay from wallet" : "Place order"}{quote ? ` · ${formatNpr(quote.totalPaisa)}` : ""}</>}
        </Button>
        {quote && !quote.valid && <p className="text-center text-xs text-danger">Some items need attention. <Link href="/cart" className="underline">Review cart</Link></p>}
      </aside>
    </form>
  );
}
