"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { ProductCardData } from "@/server/catalog/queries";
import { cn } from "@/lib/utils";
import { DynamicIcon } from "./icon";
import { ProductGrid } from "./product-card";

type Cat = { slug: string; name: string; icon: string | null };
const FEATURED = "__featured";

/**
 * "Shop by category": a row of tabs you can swipe sideways, and the games of the chosen tab right
 * below, so a customer finds a game without leaving the home page.
 */
export function CategoryTabs({ categories, products }: { categories: Cat[]; products: ProductCardData[] }) {
  const featured = products.filter((p) => p.isFeatured);
  const tabs = [
    ...(featured.length ? [{ slug: FEATURED, name: "Featured", icon: null }] : []),
    ...categories.filter((c) => products.some((p) => p.category.slug === c.slug)),
  ];
  const [active, setActive] = useState(tabs[0]?.slug ?? "");
  const row = useRef<HTMLDivElement>(null);
  if (!tabs.length) return null;

  const shown = active === FEATURED ? featured : products.filter((p) => p.category.slug === active);
  const current = tabs.find((t) => t.slug === active);
  const scroll = (dir: number) => row.current?.scrollBy({ left: dir * 220, behavior: "smooth" });

  return (
    <div>
      <div className="relative -mx-4 sm:mx-0">
        <div
          ref={row}
          role="tablist"
          aria-label="Categories"
          className="no-scrollbar flex snap-x scroll-px-4 gap-2 overflow-x-auto scroll-smooth px-4 pb-1 sm:scroll-px-10 sm:px-10"
        >
          {tabs.map((t) => {
            const on = t.slug === active;
            return (
              <button
                key={t.slug}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={(e) => {
                  setActive(t.slug);
                  e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
                }}
                className={cn(
                  "flex shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2.5 text-sm font-semibold transition",
                  on ? "border-neon bg-neon text-white shadow-glow-sm" : "border-line bg-coal-2 text-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {t.slug === FEATURED ? <Star className="size-4" /> : <DynamicIcon name={t.icon ?? "gamepad-2"} className="size-4" />}
                {t.name}
              </button>
            );
          })}
        </div>
        {/* A fade at the edge hints that the row slides; arrows for mouse users. */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-ink to-transparent sm:hidden" aria-hidden />
        <button type="button" onClick={() => scroll(-1)} className="absolute left-0 top-1/2 hidden size-8 -translate-y-1/2 place-items-center rounded-full border border-line bg-coal-2 text-muted hover:text-fg sm:grid" aria-label="Scroll categories left">
          <ChevronLeft className="size-4" />
        </button>
        <button type="button" onClick={() => scroll(1)} className="absolute right-0 top-1/2 hidden size-8 -translate-y-1/2 place-items-center rounded-full border border-line bg-coal-2 text-muted hover:text-fg sm:grid" aria-label="Scroll categories right">
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div role="tabpanel" aria-label={current?.name} className="mt-4 sm:mt-6">
        <ProductGrid products={shown.slice(0, 12)} />
        {active !== FEATURED && (
          <div className="mt-4 text-center">
            <Link href={`/categories/${active}`} className="text-sm font-semibold text-neon-soft hover:text-fg">
              See all {current?.name} →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
