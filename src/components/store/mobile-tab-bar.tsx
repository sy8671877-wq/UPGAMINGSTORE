"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Gamepad2, Home, Plus, User } from "lucide-react";
import { cn } from "@/lib/utils";

/** Phone-only bottom navigation. Hidden where a page has its own bottom bar (product buy bar, checkout). */
export function MobileTabBar({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  if (pathname.startsWith("/products/") || pathname.startsWith("/checkout")) return null;

  const gate = (href: string) => (signedIn ? href : `/login?next=${encodeURIComponent(href)}`);
  const active = (href: string) => (href === "/" || href === "/account" ? pathname === href : pathname.startsWith(href));
  const item = (href: string, label: string, Icon: typeof Home, match = href) => (
    <Link
      href={href}
      className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium", active(match) ? "text-neon-soft" : "text-faint")}
      aria-current={active(match) ? "page" : undefined}
    >
      <Icon className="size-5" />
      {label}
    </Link>
  );

  return (
    <>
      {/* keeps the last bit of the page clear of the bar */}
      <div className="h-16 sm:hidden" aria-hidden />
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl sm:hidden"
        aria-label="Quick links"
      >
        <div className="flex items-end">
          {item("/", "Home", Home)}
          {item("/games", "Games", Gamepad2)}
          <Link
            href={gate("/account/wallet")}
            className="flex flex-1 flex-col items-center gap-0.5 pb-2 text-[10px] font-medium text-faint"
            aria-current={active("/account/wallet") ? "page" : undefined}
          >
            <span className="-mt-5 grid size-12 place-items-center rounded-full border-4 border-ink bg-gradient-to-br from-neon to-[#cfcfcf] text-ink shadow-glow-sm">
              <Plus className="size-5" />
            </span>
            <span className={cn(active("/account/wallet") && "text-neon-soft")}>Wallet</span>
          </Link>
          {item(gate("/account/orders"), "Orders", ClipboardList, "/account/orders")}
          {item(gate("/account"), "Account", User, "/account")}
        </div>
      </nav>
    </>
  );
}
