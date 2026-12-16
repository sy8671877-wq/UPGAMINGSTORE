import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Clock, Wallet } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getWalletOverview, isWalletEnabled } from "@/server/wallet/service";
import { TopupForm } from "@/components/store/wallet-forms";
import { Card, EmptyState } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";
import { STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import { WALLET_MAX_TOPUP_PAISA, WALLET_MIN_TOPUP_PAISA, WALLET_QUICK_AMOUNTS_NPR, WALLET_TX_LABELS } from "@/domain/wallet";
import { pageMeta } from "@/server/seo";

export async function generateMetadata() {
  return pageMeta({ title: "My Wallet", path: "/account/wallet", description: "Your {store} wallet balance and history.", noindex: true });
}

export default async function WalletPage() {
  const user = await requireUser("/account/wallet");
  const [overview, enabled, profile] = await Promise.all([getWalletOverview(user.id), isWalletEnabled(), db.user.findUniqueOrThrow({ where: { id: user.id }, select: { phone: true } })]);

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-[var(--radius-card)] border border-neon/40 bg-gradient-to-br from-neon/25 via-coal-2 to-coal p-6 shadow-glow sm:p-8">
        <Wallet className="absolute -right-6 -top-6 size-40 text-neon/10" aria-hidden />
        <p className="eyebrow">UP Wallet</p>
        <p className="mt-2 text-sm text-muted">Available balance</p>
        <p className="mt-1 font-display text-4xl font-bold sm:text-5xl" data-testid="wallet-balance">{formatNpr(overview.balancePaisa)}</p>
        <p className="mt-3 max-w-md text-sm text-muted">Add money once, then pay for any top-up in one tap. No screenshot, no waiting for payment checks.</p>
      </section>

      {overview.openTopups.length > 0 && (
        <Card className="border-warning/30">
          <h2 className="flex items-center gap-2 font-semibold"><Clock className="size-4 text-warning" /> Waiting for payment</h2>
          <ul className="mt-3 space-y-2">
            {overview.openTopups.map((t) => (
              <li key={t.orderNumber} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-coal-2 p-3 text-sm">
                <span><strong>{formatNpr(t.totalPaisa)}</strong> <span className="text-muted">· {STATUS_LABELS[t.status as OrderStatusValue]}</span></span>
                <Link href={`/orders/${t.orderNumber}`} className="font-semibold text-neon-soft hover:text-fg">{t.status === "PENDING_PAYMENT" ? "Pay now →" : "View →"}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">Add money</h2>
        {enabled ? (
          <div className="mt-4">
            <TopupForm phone={profile.phone ?? ""} quickAmounts={WALLET_QUICK_AMOUNTS_NPR} minNpr={WALLET_MIN_TOPUP_PAISA / 100} maxNpr={WALLET_MAX_TOPUP_PAISA / 100} />
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Adding money is paused right now. You can still use your balance.</p>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">History</h2>
        {overview.transactions.length === 0 ? (
          <div className="mt-4"><EmptyState icon={<Wallet className="size-6" />} title="No wallet activity yet" text="Money you add and spend shows up here." /></div>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {overview.transactions.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-3">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full ${t.amountPaisa > 0 ? "bg-success/15 text-success" : "bg-coal-3 text-muted"}`}>
                  {t.amountPaisa > 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{WALLET_TX_LABELS[t.type] ?? t.type}</p>
                  <p className="truncate text-xs text-faint">
                    {t.order ? <Link href={`/orders/${t.order.orderNumber}`} className="font-mono hover:text-fg">{t.order.orderNumber}</Link> : t.note}
                    {" · "}{formatDateTime(t.createdAt)}
                  </p>
                </div>
                <div className="text-right">
                  <p className={`font-semibold ${t.amountPaisa > 0 ? "text-success" : ""}`}>{t.amountPaisa > 0 ? "+" : "−"}{formatNpr(Math.abs(t.amountPaisa))}</p>
                  <p className="text-xs text-faint">Balance {formatNpr(t.balanceAfterPaisa)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
