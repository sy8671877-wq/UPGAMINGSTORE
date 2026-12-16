"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutDashboard, LogOut, Menu, Search, User, Wallet, X } from "lucide-react";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/actions/auth";
import { Logo } from "./logo";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/games", label: "Games" },
  { href: "/categories", label: "Categories" },
  { href: "/track", label: "Track Order" },
];

export function Header({ storeName, user }: { storeName: string; user: { name: string; isStaff: boolean; walletPaisa?: number } | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    setOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    router.push(`/games?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-ink/80 backdrop-blur-xl">
      <div className="container-x flex h-16 items-center gap-3 lg:h-18">
        <Logo name={storeName} />
        <nav className="ml-8 hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition",
                isActive(n.href) ? "text-fg bg-coal-2" : "text-muted hover:text-fg",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <form onSubmit={submitSearch} className="ml-auto hidden w-64 md:block xl:w-80" role="search">
          <label className="relative block">
            <span className="sr-only">Search products</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search games & top-ups"
              className="h-10 w-full rounded-xl border border-line bg-coal-2 pl-9 pr-3 text-sm placeholder:text-faint focus:border-neon focus:outline-none"
            />
          </label>
        </form>

        <div className="ml-auto flex items-center gap-1 md:ml-2">
          <button
            type="button"
            className="grid size-10 place-items-center rounded-xl text-muted hover:bg-coal-2 hover:text-fg md:hidden"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search"
          >
            <Search className="size-5" />
          </button>
          {user && (
            // Phones: the wallet balance sits in the header (the profile is in the bottom bar).
            <Link
              href="/account/wallet"
              className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-neon/30 bg-neon/10 px-2.5 text-sm font-semibold text-fg hover:border-neon/60 sm:hidden"
              aria-label={`My wallet: ${formatNpr(user.walletPaisa ?? 0)}`}
            >
              <Wallet className="size-4 text-neon-soft" /> {formatNpr(user.walletPaisa ?? 0)}
            </Link>
          )}
          {user ? (
            <div className="hidden items-center gap-1 sm:flex">
              {user.isStaff && (
                <Link href="/admin" className="grid size-10 place-items-center rounded-xl text-muted hover:bg-coal-2 hover:text-fg" aria-label="Admin dashboard" title="Admin dashboard">
                  <LayoutDashboard className="size-5" />
                </Link>
              )}
              <Link href="/account/wallet" className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-neon/30 bg-neon/10 px-3 text-sm font-semibold text-fg hover:border-neon/60" title="My wallet" aria-label={`My wallet: ${formatNpr(user.walletPaisa ?? 0)}`}>
                <Wallet className="size-4 text-neon-soft" /> {formatNpr(user.walletPaisa ?? 0)}
              </Link>
              <Link href="/account" className="flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted hover:bg-coal-2 hover:text-fg">
                <User className="size-4" /> <span className="max-w-28 truncate">{user.name.split(" ")[0]}</span>
              </Link>
              <form action={logoutAction}>
                <button className="grid size-10 place-items-center rounded-xl text-muted hover:bg-coal-2 hover:text-fg" aria-label="Sign out" title="Sign out">
                  <LogOut className="size-4" />
                </button>
              </form>
            </div>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <Link href="/login" className="h-10 rounded-xl px-3 text-sm font-medium leading-10 text-muted hover:text-fg">
                Login
              </Link>
              <Link href="/register" className="h-10 rounded-xl bg-gradient-to-r from-neon to-[#cfcfcf] px-4 text-sm font-semibold leading-10 text-ink shadow-glow-sm">
                Register
              </Link>
            </div>
          )}
          <button
            type="button"
            className="grid size-10 place-items-center rounded-xl text-muted hover:bg-coal-2 hover:text-fg lg:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label="Menu"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {searchOpen && (
        <form onSubmit={submitSearch} className="container-x pb-3 md:hidden" role="search">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search games & top-ups"
            aria-label="Search products"
            className="h-11 w-full rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none"
          />
        </form>
      )}

      {open && (
        <div className="border-t border-line bg-coal lg:hidden">
          <nav className="container-x flex flex-col py-3" aria-label="Mobile">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={cn("rounded-lg px-3 py-3 text-base font-medium", isActive(n.href) ? "bg-coal-2 text-fg" : "text-muted")}>
                {n.label}
              </Link>
            ))}
            <div className="my-2 h-px bg-line" />
            {user ? (
              <>
                {user.isStaff && (
                  <Link href="/admin" className="rounded-lg px-3 py-3 text-base font-medium text-neon-soft">
                    Admin dashboard
                  </Link>
                )}
                <Link href="/account/wallet" className="flex items-center justify-between rounded-lg px-3 py-3 text-base font-medium text-muted">
                  <span className="flex items-center gap-2"><Wallet className="size-4 text-neon-soft" /> Wallet</span>
                  <span className="font-semibold text-fg">{formatNpr(user.walletPaisa ?? 0)}</span>
                </Link>
                <Link href="/account" className="rounded-lg px-3 py-3 text-base font-medium text-muted">
                  My account
                </Link>
                <form action={logoutAction}>
                  <button className="w-full rounded-lg px-3 py-3 text-left text-base font-medium text-muted">Sign out</button>
                </form>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2 px-1 pt-1">
                <Link href="/login" className="rounded-xl border border-line py-3 text-center font-semibold">
                  Login
                </Link>
                <Link href="/register" className="rounded-xl bg-gradient-to-r from-neon to-[#cfcfcf] py-3 text-center font-semibold text-ink">
                  Register
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
