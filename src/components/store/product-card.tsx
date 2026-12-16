import Link from "next/link";
import { ArrowUpRight, Zap } from "lucide-react";
import type { ProductCardData } from "@/server/catalog/queries";
import { ProductArt } from "./product-art";
import { cn } from "@/lib/utils";

export function ProductCard({ product, priority }: { product: ProductCardData; priority?: boolean }) {
  const prices = product.packages;
  const from = prices[0]?.pricePaisa;
  const deal = product.deal;
  const soldOut = prices.length > 0 && prices.every((p) => p.stock === 0);
  const hasLabel = !!product.cardLabel || (product.instant && !soldOut);
  return (
    <Link
      href={`/products/${product.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-coal transition duration-300 hover:-translate-y-1 hover:border-neon/50 hover:shadow-glow sm:rounded-[var(--radius-card)]"
      data-priority={priority ? "1" : undefined}
    >
      <div className="relative aspect-square overflow-hidden sm:aspect-[4/3]">
        <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} className="transition duration-500 group-hover:scale-105" size="responsive" />
        <div className="absolute inset-x-0 bottom-0 hidden h-1/2 bg-gradient-to-t from-coal to-transparent sm:block" />
        {/* Corner tab: the product's own label, else "Instant" for automatically delivered products. */}
        {hasLabel && (
          <span
            data-testid="card-label"
            className="absolute left-0 top-0 z-10 flex max-w-[85%] items-center gap-0.5 truncate rounded-br-lg bg-info px-1.5 py-0.5 text-[9px] font-bold text-ink shadow sm:rounded-br-xl sm:px-2.5 sm:py-1 sm:text-xs"
          >
            {!product.cardLabel && <Zap className="size-2.5 shrink-0 fill-current sm:size-3" />}
            <span className="truncate">{product.cardLabel || "Instant"}</span>
          </span>
        )}
        {/* Below the corner tab when there is one, so the two never overlap on narrow phone cards. */}
        <div className={cn("absolute right-1.5 flex gap-1 sm:right-3 sm:gap-1.5", hasLabel ? "top-6 sm:top-10" : "top-1.5 sm:top-3")}>
          {deal && <span className="rounded-full bg-neon px-1.5 py-0.5 text-[9px] font-bold text-ink sm:px-2 sm:text-[11px]">DEAL</span>}
          {soldOut && <span className="rounded-full bg-coal-3 px-1.5 py-0.5 text-[9px] font-bold text-muted sm:px-2 sm:text-[11px]">SOLD OUT</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-center p-2 sm:justify-start sm:p-4">
        <p className="hidden text-[11px] font-semibold uppercase tracking-widest text-faint sm:block">{product.category.name}</p>
        <h3 className="line-clamp-2 text-center font-display text-[13px] font-semibold leading-tight sm:mt-1 sm:line-clamp-none sm:text-left sm:text-lg sm:leading-snug">{product.name}</h3>
        {product.shortDescription && <p className="mt-1 hidden text-sm text-muted sm:line-clamp-2">{product.shortDescription}</p>}
        {/* No price on the tile: customers see the packages and prices on the product page. */}
        {from === undefined && <p className="mt-1 text-center text-xs text-faint sm:text-left sm:text-sm">Coming soon</p>}
        <span className="ml-auto mt-auto hidden size-9 place-items-center rounded-xl border border-line bg-coal-2 text-muted transition group-hover:border-neon group-hover:bg-neon group-hover:text-ink sm:mt-4 sm:grid">
          <ArrowUpRight className="size-4" />
        </span>
        {product.deliveryTimeText && (
          <p className="mt-3 hidden items-center gap-1.5 border-t sm:flex border-line pt-3 text-[11px] text-faint">
            <Zap className="size-3 text-neon-soft" /> {product.deliveryTimeText}
          </p>
        )}
      </div>
    </Link>
  );
}

export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-2 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i < 4} />
      ))}
    </div>
  );
}
