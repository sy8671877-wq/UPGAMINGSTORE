"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleCheck } from "lucide-react";
import type { RecentDelivery } from "@/server/orders/recent-deliveries";

const REFRESH_MS = 60_000;

/** "just now", "5 min ago", "3 h ago", "2 days ago" */
function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/**
 * A strip under the header that keeps sliding from right to left with the latest real
 * deliveries. It refreshes itself every minute and hides when there is nothing to show.
 */
export function RecentDeliveries({ initial }: { initial: RecentDelivery[] }) {
  const [items, setItems] = useState(initial);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const res = await fetch("/api/recent-deliveries", { cache: "no-store" });
        if (res.ok && alive) setItems(((await res.json()) as { items: RecentDelivery[] }).items);
      } catch {
        // Offline for a moment: keep showing the last list.
      }
      if (alive) setNow(Date.now());
    };
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (items.length === 0) return null;

  // The list is drawn twice side by side; sliding by exactly one copy loops without a jump.
  const seconds = Math.max(24, items.length * 7);
  const row = (copy: number) => (
    <ul className="flex shrink-0 items-center" aria-hidden={copy > 0 || undefined}>
      {items.map((d) => (
        <li key={`${copy}-${d.id}`} className="flex shrink-0 items-center gap-1.5 px-5 text-xs text-muted">
          <CircleCheck className="size-3.5 shrink-0 text-success" aria-hidden />
          <span className="font-semibold text-fg">{d.who}</span>
          <span>received</span>
          <Link href={`/products/${d.productSlug}`} tabIndex={copy > 0 ? -1 : undefined} className="font-semibold text-fg hover:underline">
            {d.what}
          </Link>
          <span className="text-faint">· {d.product} · {ago(d.at, now)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label="Recently delivered orders" data-testid="recent-deliveries" className="relative flex h-8 items-center overflow-hidden border-b border-line/80 bg-coal/95">
      <p className="relative z-10 flex h-full shrink-0 items-center gap-1.5 bg-coal pl-4 pr-3 text-[10px] font-bold uppercase tracking-widest text-fg shadow-[8px_0_12px_-4px_var(--color-coal)] sm:pl-6">
        <span className="size-1.5 animate-pulse-glow rounded-full bg-success" aria-hidden />
        Delivered
      </p>
      <div className="marquee group min-w-0 flex-1 overflow-hidden">
        <div className="marquee-track flex w-max" style={{ animationDuration: `${seconds}s` }}>
          {row(0)}
          {row(1)}
        </div>
      </div>
    </section>
  );
}
