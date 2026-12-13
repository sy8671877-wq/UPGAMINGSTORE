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
      className="group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-coal transition duration-300 hover:-translate-y-1 hover:border-neon/50 hover:shadow-glow"
      data-priority={priority ? "1" : undefined}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <ProductArt name={product.name} imageKey={product.imageKey} accent={product.accentColor} className="transition duration-500 group-hover:scale-105" />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-coal to-transparent" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          {deal && <span className="rounded-full bg-neon px-2 py-0.5 text-[11px] font-bold text-white">DEAL</span>}
          {soldOut && <span className="rounded-full bg-coal-3 px-2 py-0.5 text-[11px] font-bold text-muted">SOLD OUT</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-faint">{product.category.name}</p>
        <h3 className="mt-1 font-display text-base font-semibold leading-snug sm:text-lg">{product.name}</h3>
        {product.shortDescription && <p className="mt-1 line-clamp-2 text-xs text-muted sm:text-sm">{product.shortDescription}</p>}
        <div className="mt-auto flex items-end justify-between pt-4">
          <div>
            {from !== undefined ? (
              <>
                <span className="block text-[11px] text-faint">From</span>
                <span className="font-display text-lg font-bold text-fg">{formatNpr(from)}</span>
              </>
            ) : (
              <span className="text-sm text-faint">Coming soon</span>
            )}
          </div>
          <span className="grid size-9 place-items-center rounded-xl border border-line bg-coal-2 text-muted transition group-hover:border-neon group-hover:bg-neon group-hover:text-white">
            <ArrowUpRight className="size-4" />
          </span>
        </div>
        {product.deliveryTimeText && (
          <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-3 text-[11px] text-faint">
            <Zap className="size-3 text-neon-soft" /> {product.deliveryTimeText}
          </p>
        )}
      </div>
    </Link>
  );
}

export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i < 4} />
      ))}
    </div>
  );
}
