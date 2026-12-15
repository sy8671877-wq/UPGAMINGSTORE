import Link from "next/link";
import { ArrowUpRight, Zap } from "lucide-react";
import { formatNpr } from "@/lib/money";
import type { ProductCardData } from "@/server/catalog/queries";
import { ProductArt } from "./product-art";

export function ProductCard({ product, priority }: { product: ProductCardData; priority?: boolean }) {
  const prices = product.packages;
  const from = prices[0]?.pricePaisa;
  const deal = prices.some((p) => p.compareAtPaisa && p.compareAtPaisa > p.pricePaisa);
  const soldOut = prices.length > 0 && prices.every((p) => p.stock === 0);
  return (
    <Link
      href={`/products/${product.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-coal transition duration-300 hover:-translate-y-1 hover:border-neon/50 hover:shadow-glow sm:rounded-[var(--radius-card)]"
      data-priority={priority ? "1" : undefined}
    >
      <div className="relative aspect-square overflow-hidden sm:aspect-[4/3]">
        <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} className="transition duration-500 group-hover:scale-105" size="responsive" />
        <div className="absolute inset-x-0 bottom-0 hidden h-1/2 bg-gradient-to-t from-coal to-transparent sm:block" />
        <div className="absolute left-1.5 top-1.5 flex gap-1 sm:left-3 sm:top-3 sm:gap-1.5">
          {deal && <span className="rounded-full bg-neon px-1.5 py-0.5 text-[9px] font-bold text-white sm:px-2 sm:text-[11px]">DEAL</span>}
          {soldOut && <span className="rounded-full bg-coal-3 px-1.5 py-0.5 text-[9px] font-bold text-muted sm:px-2 sm:text-[11px]">SOLD OUT</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-2 sm:p-4">
        <p className="hidden text-[11px] font-semibold uppercase tracking-widest text-faint sm:block">{product.category.name}</p>
        <h3 className="line-clamp-2 text-center font-display text-[13px] font-semibold leading-tight sm:mt-1 sm:line-clamp-none sm:text-left sm:text-lg sm:leading-snug">{product.name}</h3>
        {product.shortDescription && <p className="mt-1 hidden text-sm text-muted sm:line-clamp-2">{product.shortDescription}</p>}
        <div className="mt-auto flex items-end justify-center pt-1 sm:justify-between sm:pt-4">
          <div>
            {from !== undefined ? (
              <>
                <span className="hidden text-[11px] text-faint sm:block">From</span>
                <span className="font-display text-xs font-bold text-neon-soft sm:text-lg sm:text-fg">{formatNpr(from)}</span>
              </>
            ) : (
              <span className="text-xs text-faint sm:text-sm">Coming soon</span>
            )}
          </div>
          <span className="hidden size-9 place-items-center rounded-xl border sm:grid border-line bg-coal-2 text-muted transition group-hover:border-neon group-hover:bg-neon group-hover:text-white">
            <ArrowUpRight className="size-4" />
          </span>
        </div>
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
