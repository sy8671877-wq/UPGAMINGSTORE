"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { cart, useCart } from "@/components/store/cart-store";
import { useQuote } from "@/components/store/use-quote";
import { ProductArt } from "@/components/store/product-art";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";

export function CartView() {
  const items = useCart();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { quote, error, loading } = useQuote(items, "");

  if (!mounted) return <div className="mt-10 h-40 animate-pulse rounded-2xl bg-coal" />;
  if (items.length === 0)
    return (
      <div className="mt-10">
        <EmptyState icon={<ShoppingCart className="size-6" />} title="Your cart is empty" text="Pick a game and package to get started." action={<ButtonLink href="/games">Browse games</ButtonLink>} />
      </div>
    );

  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_360px]">
      <ul className="space-y-3">
        {items.map((item, idx) => {
          const line = quote?.lines[idx];
          return (
            <li key={item.lineId} className="surface flex gap-4 p-4">
              <Link href={`/products/${item.productSlug}`} className="size-20 shrink-0 overflow-hidden rounded-xl border border-line sm:size-24">
                <ProductArt name={line?.productName ?? item.productName} imageKey={line?.imageKey} accent={line?.accentColor} size="sm" />
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{line?.productName ?? item.productName}</p>
                    <p className="text-sm text-muted">{line?.packageName || item.packageName}</p>
                  </div>
                  <button onClick={() => cart.remove(item.lineId)} className="grid size-9 shrink-0 place-items-center rounded-lg text-faint hover:bg-danger/10 hover:text-danger" aria-label={`Remove ${item.productName}`}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {Object.keys(item.fields).length > 0 && (
                  <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {(line?.fieldValues.length ? line.fieldValues : Object.entries(item.fields).map(([k, v]) => ({ key: k, label: k, value: v }))).map((f) => (
                      <div key={f.key} className="flex gap-1"><dt className="text-faint">{f.label}:</dt><dd className="font-mono text-fg/90">{f.value}</dd></div>
                    ))}
                  </dl>
                )}
                {line?.error && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-danger"><AlertTriangle className="size-3.5" /> {line.error}</p>
                )}
                <div className="mt-3 flex items-center justify-between">
                  <div className="flex items-center rounded-lg border border-line bg-coal-2">
                    <button className="grid size-8 place-items-center text-muted hover:text-fg disabled:opacity-30" onClick={() => cart.setQuantity(item.lineId, item.quantity - 1)} disabled={item.quantity <= 1} aria-label="Decrease quantity"><Minus className="size-3.5" /></button>
                    <span className="w-8 text-center text-sm font-semibold">{item.quantity}</span>
                    <button className="grid size-8 place-items-center text-muted hover:text-fg" onClick={() => cart.setQuantity(item.lineId, item.quantity + 1)} aria-label="Increase quantity"><Plus className="size-3.5" /></button>
                  </div>
                  <span className="font-display font-bold">{line ? formatNpr(line.lineTotalPaisa) : "…"}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <aside className="surface h-fit space-y-4 p-6 lg:sticky lg:top-28">
        <h2 className="text-lg font-semibold">Summary</h2>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-between text-sm"><span className="text-muted">Subtotal</span><span className="font-semibold">{quote ? formatNpr(quote.subtotalPaisa) : "…"}</span></div>
        <p className="text-xs text-faint">Have a coupon? Apply it at checkout.</p>
        <div className="flex items-end justify-between border-t border-line pt-4">
          <span className="text-muted">Total</span>
          <span className="font-display text-2xl font-bold">{loading && !quote ? <Loader2 className="size-5 animate-spin" /> : quote ? formatNpr(quote.subtotalPaisa) : "—"}</span>
        </div>
        {quote && !quote.valid ? (
          <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger">Please fix or remove the items marked above before checking out.</p>
        ) : null}
        <ButtonLink href="/checkout" className={`w-full ${quote && !quote.valid ? "pointer-events-none opacity-50" : ""}`} size="lg" aria-disabled={!!quote && !quote.valid}>
          Proceed to checkout
        </ButtonLink>
        <Link href="/games" className="block text-center text-sm text-muted hover:text-fg">Continue shopping</Link>
      </aside>
    </div>
  );
}
