import { Check, X } from "lucide-react";
import { CUSTOMER_TIMELINE, STATUS_DESCRIPTIONS, STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";
import { cn } from "@/lib/utils";

export function OrderTimeline({ status }: { status: string }) {
  const s = status as OrderStatusValue;
  const terminalBad = s === "REJECTED" || s === "CANCELLED" || s === "REFUNDED";
  const current = CUSTOMER_TIMELINE.indexOf(s);
  return (
    <div>
      <ol className="grid grid-cols-5 gap-1" aria-label="Order progress">
        {CUSTOMER_TIMELINE.map((step, i) => {
          const done = !terminalBad && (i < current || s === "COMPLETED");
          const active = !terminalBad && i === current && s !== "COMPLETED";
          return (
            <li key={step} className="flex flex-col items-center text-center" aria-current={active ? "step" : undefined}>
              <div className="flex w-full items-center">
                <span className={cn("h-0.5 flex-1", i === 0 ? "opacity-0" : done || active ? "bg-neon" : "bg-line")} />
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full border text-xs font-bold transition",
                    done && "border-neon bg-neon text-white",
                    active && "border-neon bg-neon/15 text-neon-soft shadow-glow-sm",
                    !done && !active && "border-line bg-coal-2 text-faint",
                  )}
                >
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span className={cn("h-0.5 flex-1", i === CUSTOMER_TIMELINE.length - 1 ? "opacity-0" : done ? "bg-neon" : "bg-line")} />
              </div>
              <span className={cn("mt-2 text-[10px] font-semibold leading-tight sm:text-xs", done || active ? "text-fg" : "text-faint")}>{STATUS_LABELS[step]}</span>
            </li>
          );
        })}
      </ol>
      <div className={cn("mt-5 flex items-start gap-3 rounded-xl border p-4 text-sm", terminalBad ? "border-danger/30 bg-danger/5" : "border-neon/25 bg-neon/5")}>
        {terminalBad && <X className="mt-0.5 size-4 shrink-0 text-danger" />}
        <div>
          <p className="font-semibold">{STATUS_LABELS[s]}</p>
          <p className="mt-0.5 text-muted">{STATUS_DESCRIPTIONS[s]}</p>
        </div>
      </div>
    </div>
  );
}
