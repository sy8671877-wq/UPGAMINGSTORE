"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BadgePercent, LayoutDashboard, Package, UserCog, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/account", label: "Dashboard", icon: LayoutDashboard },
  { href: "/account/orders", label: "My orders", icon: Package },
  { href: "/account/wallet", label: "Wallet", icon: Wallet },
  { href: "/account/profile", label: "Profile & security", icon: UserCog },
];

/** Account sections. Phones: a 2×2 grid so every tab is visible; wide screens: a row, then a sidebar column. */
export function AccountNav({ isReseller = false }: { isReseller?: boolean }) {
  const path = usePathname();
  const items = isReseller ? [...ITEMS, { href: "/account/reseller", label: "Reseller", icon: BadgePercent }] : ITEMS;
  return (
    <nav className={cn("grid grid-cols-2 gap-2.5 lg:grid-cols-1", isReseller ? "sm:grid-cols-5 [&>a:last-child]:col-span-2 sm:[&>a:last-child]:col-span-1" : "sm:grid-cols-4")} aria-label="Account">
      {items.map((i) => {
        const active = i.href === "/account" ? path === i.href : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-semibold leading-tight transition",
              active
                ? "border-neon bg-neon text-ink shadow-glow-sm"
                : "border-line-strong bg-coal-2 text-fg hover:border-neon/70 hover:bg-coal-3",
            )}
          >
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-lg",
                active ? "bg-ink text-neon" : "border border-line bg-ink text-neon-soft",
              )}
            >
              <i.icon className="size-4" />
            </span>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
