"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { payFromWalletAction, startTopupAction } from "@/app/actions/wallet";
import { Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/validation";

export function TopupForm({ phone, quickAmounts, minNpr, maxNpr }: { phone: string; quickAmounts: number[]; minNpr: number; maxNpr: number }) {
  const [state, action] = useActionState<FormState, FormData>(startTopupAction, {});
  const [amount, setAmount] = useState("500");
  const [key, setKey] = useState("");
  useEffect(() => setKey(crypto.randomUUID()), []);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="idempotencyKey" value={key} />
      <div>
        <p className="mb-2 text-sm font-medium">Choose an amount</p>
        <div className="flex flex-wrap gap-2">
          {quickAmounts.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAmount(String(a))}
              className={cn("rounded-xl border px-4 py-2 text-sm font-semibold transition", amount === String(a) ? "border-neon bg-neon/15 text-fg" : "border-line bg-coal-2 text-muted hover:border-line-strong hover:text-fg")}
            >
              NPR {a.toLocaleString("en-IN")}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (NPR)" htmlFor="amount" required error={state.errors?.amount} hint={`From NPR ${minNpr} to NPR ${maxNpr.toLocaleString("en-IN")}`}>
          <Input id="amount" name="amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        </Field>
        <Field label="Phone number" htmlFor="phone" required error={state.errors?.phone} hint="Used for the payment.">
          <Input id="phone" name="phone" type="tel" defaultValue={phone} autoComplete="tel" />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton size="lg" className="w-full sm:w-auto" disabled={!key || !amount} pendingText="Starting…">
        <Wallet className="size-4" /> Add {amount ? formatNpr(Number(amount) * 100) : "money"}
      </SubmitButton>
      <p className="text-xs text-faint">Next you pay this amount online or by QR. It is added to your wallet as soon as the payment is confirmed. Wallet money can be spent on any top-up in this store.</p>
    </form>
  );
}

/** "Pay from wallet" box on an unpaid order. */
export function PayFromWallet({ orderNumber, totalPaisa, balancePaisa }: { orderNumber: string; totalPaisa: number; balancePaisa: number }) {
  const [state, action] = useActionState<FormState, FormData>(payFromWalletAction, {});
  const enough = balancePaisa >= totalPaisa;
  return (
    <form action={action} className="rounded-xl border border-neon/40 bg-neon/5 p-4">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-neon/15 text-neon-soft"><Wallet className="size-5" /></span>
          <div>
            <p className="font-semibold">Pay from your wallet</p>
            <p className="text-sm text-muted">Balance: <strong className="text-fg">{formatNpr(balancePaisa)}</strong></p>
          </div>
        </div>
        {enough ? (
          <SubmitButton pendingText="Paying…">Pay {formatNpr(totalPaisa)} now</SubmitButton>
        ) : (
          <Link href="/account/wallet" className="text-sm font-semibold text-neon-soft hover:text-fg">Add {formatNpr(totalPaisa - balancePaisa)} or more →</Link>
        )}
      </div>
      {!enough && <p className="mt-2 text-xs text-muted">Not enough balance for this order. Add money to your wallet, or pay below.</p>}
      <div className="mt-3 empty:hidden"><FormMessage state={state.ok ? {} : state} /></div>
    </form>
  );
}
