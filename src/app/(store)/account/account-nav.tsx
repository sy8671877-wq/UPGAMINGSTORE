"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Package, UserCog, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/account", label: "Dashboard", icon: LayoutDashboard },
  { href: "/account/orders", label: "My orders", icon: Package },
  { href: "/account/wallet", label: "Wallet", icon: Wallet },
  { href: "/account/profile", label: "Profile & security", icon: UserCog },
];

export function AccountNav() {
  const path = usePathname();
  return (
    <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0" aria-label="Account">
      {ITEMS.map((i) => {
        const active = i.href === "/account" ? path === i.href : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={cn("flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition", active ? "bg-neon/15 text-fg ring-1 ring-neon/40" : "text-muted hover:bg-coal-2 hover:text-fg")}>
            <i.icon className="size-4" /> {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
