import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { inputClass, textareaClass } from "@/lib/styles";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "neon" | "warning" | "success" | "danger" }) {
  return (
    <div className={cn("surface p-4 sm:p-5", tone === "warning" && "border-warning/30", tone === "neon" && "border-neon/30", tone === "danger" && "border-danger/30")}>
      <p className="text-xs font-medium text-faint">{label}</p>
      <p className={cn("mt-1.5 font-display text-xl font-bold sm:text-2xl", tone === "warning" && "text-warning", tone === "success" && "text-success", tone === "danger" && "text-danger")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("surface overflow-x-auto p-0", className)}>
      <table className="w-full min-w-[640px] text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_th]:text-xs [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-faint [&_thead]:border-b [&_thead]:border-line [&_tbody_tr]:border-b [&_tbody_tr]:border-line/60 [&_tbody_tr:last-child]:border-0 [&_tbody_tr:hover]:bg-coal-2/60">
        {children}
      </table>
    </div>
  );
}

export function Panel({ title, children, actions, className }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={cn("surface p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Lightweight labelled input for server-rendered admin forms. */
export function F({
  label,
  name,
  type = "text",
  defaultValue,
  required,
  placeholder,
  hint,
  step,
  min,
  max,
  className,
  rows,
  maxLength,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string | number | null;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  step?: string;
  min?: number;
  max?: number;
  className?: string;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-xs font-medium text-muted">
        {label}
        {required && <span className="text-neon-soft"> *</span>}
      </span>
      {type === "textarea" ? (
        <textarea name={name} defaultValue={defaultValue ?? ""} required={required} placeholder={placeholder} rows={rows ?? 3} maxLength={maxLength} className={textareaClass} />
      ) : (
        <input name={name} type={type} defaultValue={defaultValue ?? ""} required={required} placeholder={placeholder} step={step} min={min} max={max} maxLength={maxLength} className={inputClass} />
      )}
      {hint && <span className="block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

export function Check({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4 accent-white" /> {label}
    </label>
  );
}

export function Sel({ label, name, options, defaultValue, className }: { label: string; name: string; options: [string, string][]; defaultValue?: string; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-xs font-medium text-muted">{label}</span>
      {/* keyed by the saved value: after a save, React resets the form to the select's FIRST default, so remount it with the new one */}
      <select key={defaultValue ?? ""} name={name} defaultValue={defaultValue} className={inputClass}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </label>
  );
}

export function Pagination({ page, total, perPage, href }: { page: number; total: number; perPage: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>Page {page} of {pages} · {total} total</span>
      <div className="flex gap-2">
        {page > 1 && <Link className="rounded-lg border border-line px-3 py-1.5 hover:border-neon" href={href(page - 1)}>← Prev</Link>}
        {page < pages && <Link className="rounded-lg border border-line px-3 py-1.5 hover:border-neon" href={href(page + 1)}>Next →</Link>}
      </div>
    </div>
  );
}
