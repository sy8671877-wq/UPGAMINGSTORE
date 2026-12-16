import Link from "next/link";
import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { listCategories, listProducts } from "@/server/catalog/queries";
import { ProductGrid } from "@/components/store/product-card";
import { EmptyState } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pageMeta } from "@/server/seo";
import { getPaymentWording } from "@/server/payments/wording";

export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const w = await getPaymentWording();
  const pay = w.hasOnline ? "pay with Fonepay QR, eSewa or Khalti" : "pay with Fonepay QR";
  const meta = await pageMeta({ title: "All Games & Top-ups", path: "/games", description: [`Browse every game top-up, gift card and gaming subscription at {store}. Compare NPR prices and ${pay}.`, "Delivered in minutes."] });
  // Search results and sorted views are copies of this page: keep them out of search, follow the links.
  const sp = await searchParams;
  return sp.q || sp.category || sp.sort ? { ...meta, robots: { index: false, follow: true } } : meta;
}

const SORTS = [
  ["popular", "Popular"],
  ["newest", "Newest"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["name", "Name"],
] as const;

type SP = Promise<{ q?: string; category?: string; sort?: string }>;

export default async function GamesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const sort = (SORTS.find(([k]) => k === sp.sort)?.[0] ?? "popular") as (typeof SORTS)[number][0];
  const [products, categories] = await Promise.all([listProducts({ q, category: sp.category, sort }), listCategories()]);
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: q || undefined, category: sp.category, sort: sort === "popular" ? undefined : sort, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/games?${s}` : "/games";
  };

  return (
    <div className="container-x py-5 sm:py-14">
      <p className="eyebrow mb-2 hidden sm:block">Catalog</p>
      <h1 className="text-2xl font-bold sm:text-4xl">{q ? <>Results for “{q}”</> : "All games & top-ups"}</h1>

      <div className="mt-4 flex flex-col gap-3 sm:mt-8 sm:gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={qs({ category: undefined })} className={chip(!sp.category)}>All</Link>
          {categories.map((c) => (
            <Link key={c.id} href={qs({ category: c.slug })} className={chip(sp.category === c.slug)}>
              {c.name}
            </Link>
          ))}
        </div>
        <form className="flex gap-2" action="/games">
          {sp.category && <input type="hidden" name="category" value={sp.category} />}
          <input name="q" defaultValue={q} placeholder="Search…" aria-label="Search products" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none sm:w-56" />
          <select name="sort" defaultValue={sort} aria-label="Sort" className="h-10 rounded-xl border border-line bg-coal-2 px-3 text-sm focus:border-neon focus:outline-none">
            {SORTS.map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
          <button className="h-10 rounded-xl border border-line bg-coal-3 px-4 text-sm font-semibold hover:border-neon">Go</button>
        </form>
      </div>

      <p className="mt-4 text-sm text-faint sm:mt-6">{products.length} {products.length === 1 ? "product" : "products"}</p>
      <div className="mt-4">
        {products.length ? (
          <ProductGrid products={products} />
        ) : (
          <EmptyState icon={<SearchX className="size-6" />} title="No products found" text="Try a different search term or category." action={<ButtonLink href="/games" variant="secondary">Clear filters</ButtonLink>} />
        )}
      </div>
    </div>
  );
}

function chip(active: boolean) {
  return cn(
    "shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition",
    active ? "border-neon bg-neon/15 text-fg shadow-glow-sm" : "border-line bg-coal-2 text-muted hover:text-fg",
  );
}
