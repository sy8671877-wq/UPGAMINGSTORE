import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type OrderStatusValue } from "@/domain/order-status";

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", toneClass[tone], className)}>
      {children}
    </span>
  );
}

type Tone = "neutral" | "neon" | "success" | "warning" | "danger" | "info";
const toneClass: Record<Tone, string> = {
  neutral: "border-line bg-coal-2 text-muted",
  neon: "border-neon/40 bg-neon/10 text-neon-soft",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
  info: "border-info/30 bg-info/10 text-info",
};

const statusTone: Record<OrderStatusValue, Tone> = {
  PENDING_PAYMENT: "warning",
  PENDING_VERIFICATION: "info",
  PAID: "neon",
  PROCESSING: "neon",
  COMPLETED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
  REFUNDED: "neutral",
};

export function StatusBadge({ status }: { status: string }) {
  const s = status as OrderStatusValue;
  return <Badge tone={statusTone[s] ?? "neutral"}>{STATUS_LABELS[s] ?? status}</Badge>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("surface p-5 sm:p-6", className)}>{children}</div>;
}

export function SectionHeading({ eyebrow, title, action, className }: { eyebrow?: string; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3 sm:mb-8 sm:flex-wrap sm:gap-4", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1 hidden sm:mb-2 sm:block">{eyebrow}</p>}
        <h2 className="border-l-4 border-neon pl-2 text-lg font-semibold sm:border-0 sm:pl-0 sm:text-3xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, text, action, icon }: { title: string; text?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="surface flex flex-col items-center px-6 py-14 text-center">
      {icon && <div className="mb-4 grid size-14 place-items-center rounded-2xl border border-line bg-coal-2 text-neon-soft">{icon}</div>}
      <h3 className="text-lg font-semibold">{title}</h3>
      {text && <p className="mt-2 max-w-md text-sm text-muted">{text}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

/** Renders admin-entered plain text safely (React escapes it) with paragraphs and line breaks. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = text.split(/\n{2,}/).filter(Boolean);
  return (
    <div className={cn("prose-store", className)}>
      {blocks.map((b, i) =>
        b.startsWith("## ") ? (
          <h2 key={i}>{b.slice(3)}</h2>
        ) : b.split("\n").every((l) => l.startsWith("- ")) ? (
          <ul key={i}>
            {b.split("\n").map((l, j) => (
              <li key={j}>{l.slice(2)}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">
            {b}
          </p>
        ),
      )}
    </div>
  );
}
