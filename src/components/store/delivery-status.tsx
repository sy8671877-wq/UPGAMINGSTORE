import { Check, Clock, Hourglass, PackageCheck, ShieldCheck, Zap } from "lucide-react";
import { AutoRefresh } from "./auto-refresh";
import { ButtonLink } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";

type Item = { id: string; productName: string; packageName: string; quantity: number; fieldValues: unknown };

export type DeliveryStatusProps = {
  status: string;
  automatic: boolean; // every item is delivered automatically
  deliveringSince: Date | null; // when the order became Paid
  completedAt: Date | null;
  deliveryNote: string | null;
  items: Item[];
  paymentRef: string | null;
  supportHours: string;
  topup?: { amountPaisa: number } | null; // wallet top-up instead of a game top-up
};

const STEPS = ["Payment received", "Delivering", "Delivered"] as const;
const TOPUP_STEPS = ["Payment received", "Adding money", "Added"] as const;
const SLOW_AFTER_MS = 10 * 60_000;

/**
 * Big status panel for the customer's order page, shown from payment to delivery. The page refreshes
 * itself while the order is moving, so the panel turns into "Delivered" without the customer doing anything.
 */
export function DeliveryStatus(p: DeliveryStatusProps) {
  const phase =
    p.status === "PENDING_VERIFICATION" ? "verifying" : p.status === "PAID" || p.status === "PROCESSING" ? "delivering" : p.status === "COMPLETED" ? "delivered" : null;
  if (!phase) return null;

  const step = phase === "verifying" ? 0 : phase === "delivering" ? 1 : 3;
  const slow = phase === "delivering" && p.automatic && p.deliveringSince && Date.now() - p.deliveringSince.getTime() > SLOW_AFTER_MS;
  const targets = p.items.map((i) => {
    const fields = (Array.isArray(i.fieldValues) ? i.fieldValues : []) as { label: string; value: string }[];
    return { id: i.id, what: `${i.packageName}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`, product: i.productName, to: fields.map((f) => `${f.label}: ${f.value}`).join(" · ") };
  });

  const steps = p.topup ? TOPUP_STEPS : STEPS;
  const title = phase === "verifying" ? "Checking your payment" : p.topup ? (phase === "delivering" ? "Adding money to your wallet" : "Money added!") : phase === "delivering" ? "Delivering your order" : "Delivered!";
  const subtitle = p.topup
    ? phase === "verifying"
      ? "We received your payment proof. A team member is checking it now."
      : phase === "delivering"
        ? "Payment confirmed. Your wallet is being updated."
        : `${formatNpr(p.topup.amountPaisa)} is in your wallet, ready to spend.`
    : phase === "verifying"
      ? "We received your payment proof. A team member is checking it now."
      : phase === "delivering"
        ? "Payment confirmed. We are delivering your top-up now."
        : "Your top-up has been delivered. Enjoy your game!";
  const eta =
    phase === "verifying"
      ? `Usually confirmed within minutes during support hours (${p.supportHours}).`
      : phase === "delivering"
        ? slow
          ? "Taking a little longer than usual. Our team has been notified, so there is no need to pay again."
          : p.automatic || p.topup
            ? p.topup ? "Usually takes a few seconds." : "Usually delivered within 1–2 minutes."
            : `Usually delivered within minutes during support hours (${p.supportHours}).`
        : null;

  return (
    <section
      aria-live="polite"
      className={cn(
        "relative overflow-hidden rounded-[var(--radius-card)] border px-5 py-10 text-center sm:px-10 sm:py-12",
        phase === "delivered" ? "border-success/40 bg-success/5" : "border-neon/40 bg-neon/5 shadow-glow",
      )}
    >
      {/* Status icon */}
      <div className="relative mx-auto grid size-28 place-items-center">
        {phase === "delivered" ? (
          <>
            <span className="absolute inset-0 rounded-full border-2 border-success/60 animate-ring-burst" />
            <span className="absolute inset-0 rounded-full border-4 border-success/70" />
            <span className="grid size-20 place-items-center rounded-full bg-success text-white animate-pop-in">
              <Check className="size-10" strokeWidth={3} />
            </span>
            {[
              "left-0 top-3", "right-1 top-1", "-right-3 top-14", "right-3 bottom-0", "-left-3 bottom-6", "left-6 -top-3",
            ].map((pos, i) => (
              <span key={pos} className={cn("absolute size-2 rounded-full animate-float-dot", i % 2 ? "bg-success" : "bg-neon-soft", pos)} style={{ animationDelay: `${i * 0.25}s` }} />
            ))}
          </>
        ) : (
          <>
            <svg viewBox="0 0 112 112" className="absolute inset-0 size-full animate-spin [animation-duration:1.6s]" aria-hidden>
              <circle cx="56" cy="56" r="50" fill="none" stroke="currentColor" strokeWidth="6" className="text-line" />
              <circle cx="56" cy="56" r="50" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeDasharray="90 225" className="text-neon" />
            </svg>
            <span className="grid size-20 place-items-center rounded-full bg-neon/15 text-neon-soft animate-pulse-glow">
              {phase === "verifying" ? <ShieldCheck className="size-9" /> : <Zap className="size-9" />}
            </span>
          </>
        )}
      </div>

      <h2 className={cn("mt-6 font-display text-3xl font-bold sm:text-4xl", phase === "delivered" && "text-success")}>{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">{subtitle}</p>
      {eta && (
        <p className={cn("mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium", slow ? "bg-warning/10 text-warning" : "bg-neon/10 text-neon-soft")}>
          {slow ? <Hourglass className="size-4" /> : phase === "verifying" ? <Clock className="size-4" /> : <Zap className="size-4" />}
          {eta}
        </p>
      )}

      {/* Steps */}
      <ol className="mx-auto mt-8 grid max-w-md grid-cols-3" aria-label="Delivery progress">
        {steps.map((label, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <li key={label} className="flex flex-col items-center" aria-current={active ? "step" : undefined}>
              <div className="flex w-full items-center">
                <span className={cn("h-0.5 flex-1", i === 0 ? "opacity-0" : done || active ? (phase === "delivered" ? "bg-success" : "bg-neon") : "bg-line")} />
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                    done && (phase === "delivered" ? "border-success bg-success text-white" : "border-neon bg-neon text-white"),
                    active && "border-neon bg-neon/15 text-neon-soft animate-pulse-glow",
                    !done && !active && "border-line bg-coal-2 text-faint",
                  )}
                >
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cn("h-0.5 flex-1", i === steps.length - 1 ? "opacity-0" : done ? (phase === "delivered" ? "bg-success" : "bg-neon") : "bg-line")} />
              </div>
              <span className={cn("mt-2 text-xs font-semibold", done || active ? "text-fg" : "text-faint")}>{label}</span>
            </li>
          );
        })}
      </ol>

      {/* What is being delivered, and where */}
      <ul className={cn("mx-auto mt-8 max-w-lg space-y-2 text-left", p.topup && "hidden")}>
        {targets.map((t) => (
          <li key={t.id} className="flex items-start gap-3 rounded-xl border border-line bg-coal-2/80 p-3 text-sm">
            <PackageCheck className={cn("mt-0.5 size-4 shrink-0", phase === "delivered" ? "text-success" : "text-neon-soft")} />
            <span className="min-w-0">
              <span className="font-semibold">{t.product} – {t.what}</span>
              {t.to && <span className="block break-words font-mono text-xs text-muted">{t.to}</span>}
            </span>
          </li>
        ))}
      </ul>

      {phase === "verifying" && p.paymentRef && <p className="mt-4 text-xs text-faint">Payment reference <span className="font-mono text-fg/80">{p.paymentRef}</span></p>}
      {phase === "delivered" && (
        <div className="mt-6 space-y-4">
          {p.deliveryNote && <p className="mx-auto max-w-lg whitespace-pre-line break-words text-sm text-muted">{p.deliveryNote}</p>}
          {p.completedAt && <p className="text-xs text-faint">Delivered {formatDateTime(p.completedAt)}</p>}
          {p.topup ? <ButtonLink href="/games">Spend it on a top-up</ButtonLink> : <ButtonLink href="/">Top up again</ButtonLink>}
        </div>
      )}
      {phase !== "delivered" && <p className="mt-6 text-xs text-faint">You can keep this page open. It updates by itself.</p>}

      {phase !== "delivered" && ((p.automatic || p.topup) && phase === "delivering" ? <AutoRefresh seconds={4} maxMinutes={20} /> : <AutoRefresh seconds={10} maxMinutes={60} />)}
    </section>
  );
}
