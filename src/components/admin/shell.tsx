"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3, ClipboardList, Zap, CreditCard, FileText, FolderTree, Inbox, LayoutDashboard, LogOut, Menu, Package, Receipt,
  ScrollText, Settings, Star, Store, TicketPercent, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/actions/auth";
import { LogoMark } from "@/components/store/logo";

const NAV: { href: string; label: string; icon: typeof Package; perm: string; badge?: "payments" | "orders" | "support" | "delivery" }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, perm: "admin.access" },
  { href: "/admin/payments", label: "Payment verification", icon: CreditCard, perm: "payments.verify", badge: "payments" },
  { href: "/admin/orders", label: "Orders", icon: ClipboardList, perm: "orders.view", badge: "orders" },
  { href: "/admin/delivery", label: "Auto delivery", icon: Zap, perm: "orders.view", badge: "delivery" },
  { href: "/admin/products", label: "Products", icon: Package, perm: "products.manage" },
  { href: "/admin/categories", label: "Categories", icon: FolderTree, perm: "products.manage" },
  { href: "/admin/coupons", label: "Coupons", icon: TicketPercent, perm: "coupons.manage" },
  { href: "/admin/customers", label: "Customers", icon: Users, perm: "customers.view" },
  { href: "/admin/wallets", label: "Wallet balances", icon: Wallet, perm: "customers.view" },
  { href: "/admin/reviews", label: "Reviews", icon: Star, perm: "content.manage" },
  { href: "/admin/support", label: "Support inbox", icon: Inbox, perm: "customers.view", badge: "support" },
  { href: "/admin/reports", label: "Reports", icon: BarChart3, perm: "reports.view" },
  { href: "/admin/expenses", label: "Expenses", icon: Receipt, perm: "expenses.manage" },
  { href: "/admin/content", label: "Website content", icon: FileText, perm: "content.manage" },
  { href: "/admin/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText, perm: "audit.view" },
];

export function AdminShell({
  user,
  storeName,
  badges,
  children,
}: {
  user: { name: string; role: string; permissions: string[] };
  storeName: string;
  badges: Record<"payments" | "orders" | "support" | "delivery", number>;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const items = NAV.filter((n) => user.permissions.includes(n.perm));

  const nav = (
    <nav className="flex flex-col gap-0.5 p-3" aria-label="Admin">
      {items.map((n) => {
        const active = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
        const count = n.badge ? badges[n.badge] : 0;
        return (
          <Link key={n.href} href={n.href} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition", active ? "bg-neon/15 text-fg ring-1 ring-neon/30" : "text-muted hover:bg-coal-2 hover:text-fg")}>
            <n.icon className={cn("size-4", active && "text-neon-soft")} />
            <span className="flex-1">{n.label}</span>
            {count > 0 && <span className={cn("rounded-full px-1.5 text-[11px] font-bold", n.badge === "payments" ? "bg-warning text-ink" : "bg-neon text-ink")}>{count}</span>}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-ink lg:grid lg:grid-cols-[250px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-coal lg:flex">
        <div className="flex h-16 items-center gap-2 border-b border-line px-5">
          <LogoMark className="size-8" />
          <div className="leading-tight"><p className="text-sm font-bold">{storeName}</p><p className="text-[11px] text-faint">Admin dashboard</p></div>
        </div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <UserBox user={user} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-ink/85 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-coal-2" aria-label="Open menu"><Menu className="size-5" /></button>
          <LogoMark className="size-7" />
          <span className="text-sm font-bold">Admin</span>
          {badges.payments > 0 && <Link href="/admin/payments" className="ml-auto rounded-full bg-warning px-2 py-0.5 text-xs font-bold text-ink">{badges.payments} to verify</Link>}
        </header>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-coal shadow-xl">
              <div className="flex h-14 items-center justify-between border-b border-line px-4">
                <span className="font-bold">{storeName}</span>
                <button onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-lg text-muted" aria-label="Close menu"><X className="size-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto">{nav}</div>
              <UserBox user={user} />
            </aside>
          </div>
        )}
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

function UserBox({ user }: { user: { name: string; role: string } }) {
  return (
    <div className="border-t border-line p-3">
      <div className="flex items-center gap-2 px-2 pb-2">
        <div className="grid size-8 place-items-center rounded-full bg-neon/20 text-xs font-bold text-neon-soft">{user.name.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0 leading-tight"><p className="truncate text-sm font-semibold">{user.name}</p><p className="text-[11px] capitalize text-faint">{user.role.replace("_", " ")}</p></div>
      </div>
      <div className="flex gap-1">
        <Link href="/" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs text-muted hover:bg-coal-2 hover:text-fg"><Store className="size-3.5" /> View store</Link>
        <form action={logoutAction} className="flex-1"><button className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs text-muted hover:bg-coal-2 hover:text-fg"><LogOut className="size-3.5" /> Sign out</button></form>
      </div>
    </div>
  );
}
